'use server';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { connectionReady } from '@/lib/channel';
import { prisma } from '@/lib/prisma';
import { requireProjectAccess } from '@/lib/security';
import { encryptWebhookHeaders } from '@/lib/webhooks';
import { dayStart, generate, projectLock, contextFor } from '@/lib/seller';

const admin = (id: string) => requireProjectAccess(id, 'PROJECT_ADMIN');
const reset = { enabled: false, tested: false, version: { increment: 1 } };
export async function sellerState(projectId: string) {
  await admin(projectId);
  const [project, sources, policy, credentials, used, logs] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } }),
    prisma.sellerSource.findMany({
      where: { projectId },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, active: true, url: true, kind: true, updatedAt: true },
    }),
    prisma.sellerPolicy.findUnique({ where: { projectId } }),
    prisma.wolfConfig.findUnique({ where: { projectId }, select: { model: true } }),
    prisma.sellerRun.count({ where: { projectId, createdAt: { gte: dayStart() } } }),
    prisma.sellerRun.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: { id: true, status: true, createdAt: true, source: true },
    }),
  ]);
  return { name: project.name, policy, sources, configured: !!credentials, used, logs };
}
export async function readSource(projectId: string, id: string) {
  await admin(projectId);
  return prisma.sellerSource.findFirstOrThrow({ where: { projectId, id } });
}
function cleanURL(raw: string) {
  const u = new URL(raw);
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.port ||
    u.href.length > 1024
  )
    throw Error('URL');
  return u.href;
}
export async function extractSource(projectId: string, data: FormData) {
  await admin(projectId);
  try {
    let kind: string, bytes: Buffer, name: string;
    const file = data.get('file');
    if (file instanceof File) {
      if (!file.size || file.size > 5242880) throw Error();
      kind = file.name.split('.').pop()?.toLowerCase() || '';
      if (!['pdf', 'docx', 'md', 'txt', 'csv', 'xlsx'].includes(kind)) throw Error();
      name = file.name.slice(0, 110);
      bytes = Buffer.from(await file.arrayBuffer());
    } else {
      kind = 'site';
      const url = cleanURL(String(data.get('url')));
      name = new URL(url).hostname;
      bytes = Buffer.from(url);
    }
    const body = await new Promise<string>((resolve, reject) => {
      const job = execFile(
        'python3',
        ['-I', join(process.cwd(), 'scripts/seller_extract.py'), kind],
        {
          timeout: 10500,
          killSignal: 'SIGKILL',
          maxBuffer: 360000,
          encoding: 'utf8',
          env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, LANG: 'C.UTF-8' },
        },
        (err, stdout) => (err ? reject(err) : resolve(stdout.trim())),
      );
      job.stdin?.on('error', reject);
      job.stdin?.end(bytes);
    });
    if (body.length < 5 || body.length > 80000) throw Error();
    return { body, name };
  } catch {
    return {
      error:
        'Não consegui extrair o texto. Use até 5 MB e 80 mil caracteres. Para PDF digitalizado ou site com redirecionamento, cole o texto.',
    };
  }
}
type Draft = {
  id?: string;
  title: string;
  body: string;
  kind: string;
  url: string;
  active: boolean;
  previous?: string;
};
export async function saveSource(projectId: string, d: Draft) {
  await admin(projectId);
  const title = d.title.trim(),
    body = d.body.trim();
  if (
    !title ||
    title.length > 110 ||
    body.length < 5 ||
    body.length > 80000 ||
    typeof d.active !== 'boolean' ||
    !['Arquivo', 'Site', 'Preços', 'Texto'].includes(d.kind)
  )
    return 'Confira o título e o conteúdo.';
  let url = null;
  if (d.kind === 'Site') {
    try {
      url = cleanURL(d.url);
    } catch {
      return 'Use uma URL pública HTTPS sem parâmetros.';
    }
  }
  return prisma.$transaction(async (tx) => {
    await projectLock(tx, projectId);
    const data = { title, body, url, kind: d.kind, active: d.active };
    if (d.id) {
      if (!d.previous) return 'Reabra o material.';
      const changed = await tx.sellerSource.updateMany({
        where: { projectId, id: d.id, updatedAt: new Date(d.previous) },
        data,
      });
      if (!changed.count) return 'Esta fonte foi alterada ou está indisponível. Reabra o material.';
    } else {
      if ((await tx.sellerSource.count({ where: { projectId } })) >= 50)
        return 'Limite de 50 fontes por projeto. Edite uma fonte existente.';
      await tx.sellerSource.create({ data: { projectId, ...data } });
    }
    await tx.sellerPolicy.updateMany({ where: { projectId }, data: reset });
    return '';
  });
}
export async function saveSellerConfig(
  projectId: string,
  payload: FormData,
  dailyLimit: number,
  channelId: string,
) {
  await admin(projectId);
  const key = String(payload.get('credential') || '').trim();
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 500)
    return 'Selecione entre 1 e 500 chamadas por dia.';
  if (
    channelId &&
    !(await prisma.whatsAppInstance.findFirst({
      where: { id: channelId, projectId, type: 'WHATSAPP', status: { not: 'ARCHIVED' } },
    }))
  )
    return 'Canal indisponível.';
  if (key && !/^sk-[A-Za-z0-9_-]{12,500}$/.test(key)) return 'Confira a chave da API.';
  const credential = key ? encryptWebhookHeaders({ key }) : null;
  if (
    !credential &&
    !(await prisma.wolfConfig.findUnique({ where: { projectId }, select: { projectId: true } }))
  )
    return 'Informe a chave do projeto.';
  const values = { channelId: channelId || null, dailyLimit };
  await prisma.$transaction(async (tx) => {
    await projectLock(tx, projectId);
    if (credential) {
      const data = { credential, model: 'gpt-4.1-mini' };
      await tx.wolfConfig.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
    }
    await tx.sellerPolicy.upsert({
      where: { projectId },
      create: { projectId, ...values },
      update: { ...values, ...reset },
    });
  });
  return '';
}
export async function removeSellerKey(projectId: string) {
  await admin(projectId);
  await prisma.$transaction(async (tx) => {
    await projectLock(tx, projectId);
    await tx.sellerPolicy.updateMany({ where: { projectId }, data: reset });
    await tx.wolfConfig.deleteMany({ where: { projectId } });
  });
}
export async function setAutomatic(projectId: string, enabled: boolean, version: number) {
  await admin(projectId);
  return prisma.$transaction(async (tx) => {
    await projectLock(tx, projectId);
    const policy = await tx.sellerPolicy.findUnique({ where: { projectId } });
    if (!policy || typeof enabled !== 'boolean') return 'Salve as configurações primeiro.';
    if (enabled) {
      if (!policy.tested || !policy.channelId || policy.version !== version)
        return 'Execute um teste com a configuração atual.';
      const channel = await tx.whatsAppInstance.findFirst({
        where: { id: policy.channelId, projectId, status: 'CONNECTED', type: 'WHATSAPP' },
      });
      if (!channel || !connectionReady()) return 'Conecte o WhatsApp selecionado antes de ativar.';
      if (
        !(await tx.sellerSource.count({ where: { projectId, active: true } })) ||
        !(await tx.wolfConfig.findUnique({ where: { projectId } }))
      )
        return 'Confira a API e a base ativa.';
    }
    await tx.sellerPolicy.update({ where: { projectId }, data: { enabled, version: { increment: 1 } } });
    return '';
  });
}
export async function simulateSeller(projectId: string, question: string, useApi: boolean) {
  await admin(projectId);
  if (!question.trim() || question.length > 900) return { error: 'Use uma pergunta de até 900 caracteres.' };
  if (useApi === true) return generate(projectId, question, 'TEST');
  const ref = (await contextFor(projectId, question))[0];
  return ref
    ? { source: ref.source, text: ref.body }
    : { error: 'Nenhum trecho relevante nas fontes ativas.' };
}
export async function pauseSeller(projectId: string, conversationId: string, paused: boolean) {
  await requireProjectAccess(projectId);
  if (typeof paused !== 'boolean') throw Error();
  const change = await prisma.conversation.updateMany({
    where: { id: conversationId, instance: { projectId }, sellerOptOut: false },
    data: { sellerPaused: paused },
  });
  return change.count === 1;
}
