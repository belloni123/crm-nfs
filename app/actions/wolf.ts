'use server';
import { createHash } from 'node:crypto';
import { requireProjectAccess } from '@/lib/security';
import { prisma } from '@/lib/prisma';
import { decryptWebhookHeaders, encryptWebhookHeaders } from '@/lib/webhooks';
import { askWolf, localGuide, modes, type Intent } from '@/lib/wolf';
import { opportunityStatus } from '@/lib/opportunity';

export async function wolfState(projectId: string) {
  await requireProjectAccess(projectId);
  return prisma.wolfConfig.findUnique({ where: { projectId }, select: { model: true, updatedAt: true } });
}
export async function configureWolf(projectId: string, key: string, model: string, disable = false) {
  await requireProjectAccess(projectId, 'PROJECT_ADMIN');
  if (disable) {
    await prisma.wolfConfig.deleteMany({ where: { projectId } });
    return 'Conexão removida. Guias locais disponíveis.';
  }
  if (!/^sk-[A-Za-z0-9_-]{12,500}$/.test(key) || !/^gpt-[a-z0-9.-]{1,60}$/.test(model))
    return 'Confira a chave e o modelo.';
  try {
    const credential = encryptWebhookHeaders({ key });
    if (!credential) throw Error();
    await askWolf(key, model, { intent: 'Responder', messages: ['Exemplo fictício. Preciso pensar.'] });
    await prisma.wolfConfig.upsert({
      where: { projectId },
      create: { credential, projectId, model },
      update: { credential, model },
    });
    return 'Teste aprovado. WOLF conectado neste projeto.';
  } catch {
    return 'Falha ao testar. Verifique a chave, o modelo, os créditos e a configuração do servidor. A conexão anterior foi preservada.';
  }
}
const history = {
  where: { status: { in: ['ACCEPTED', 'SENT', 'DELIVERED', 'READ'] } },
  orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  take: 10,
  select: { id: true, direction: true, messageType: true, content: true },
};
const limit = new Map<string, number[]>();
export async function suggest(
  projectId: string,
  conversationId: string,
  intent: Intent,
  draft: string,
  expected: string,
  local = false,
  instruction = '',
) {
  const { user } = await requireProjectAccess(projectId);
  if (!modes.includes(intent) || draft.length > 4096 || instruction.length > 400)
    return { error: 'Revise o rascunho.' };
  const chat = await prisma.conversation.findFirst({
    where: { id: conversationId, instance: { projectId } },
    include: {
      messages: history,
      lead: {
        select: {
          projectId: true,
          pipelineEntries: { select: { status: true, stage: { select: { name: true } } } },
        },
      },
    },
  });
  if (!chat || (chat.lead && chat.lead.projectId !== projectId)) return { error: 'Conversa indisponível.' };
  const latest = await prisma.message.findFirst({
    where: { conversationId, status: { not: 'ECHO_LINKED' } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  if ((latest?.id || '') !== expected) return { error: 'A conversa mudou. Atualize a sugestão.' };
  const inbound = chat.messages.find((m) => m.direction === 'INBOUND' && m.messageType === 'TEXT');
  const guide = localGuide(inbound?.content || '', intent === 'Outra opção');
  const config = local ? null : await prisma.wolfConfig.findUnique({ where: { projectId } });
  if (!config || !guide.message) return { advice: guide, source: 'Guia local', leadId: chat.leadId };
  const now = Date.now(),
    bucket = user.id + ':' + projectId;
  const recent = (limit.get(bucket) || []).filter((n) => n > now - 60000);
  if (recent.length >= 8) return { error: 'Limite de sugestões atingido. Tente em um minuto.' };
  limit.set(bucket, [...recent, now]);
  const clean = (v: string) =>
    v
      .replace(/\b[\w.+-]+@[\w.-]+\b/g, '[email]')
      .replace(/\+?\d[\d .()-]{7,}\d/g, '[telefone]')
      .replace(/sk-[\w-]+/g, '[chave]')
      .slice(0, 1200);
  try {
    const advice = await askWolf(decryptWebhookHeaders(config.credential).key, config.model, {
      intent,
      orientacaoDoVendedor: clean(instruction),
      draft: clean(draft),
      stages: chat.lead?.pipelineEntries.map((e) => ({
        stage: e.stage.name,
        status: opportunityStatus(e.status, e.stage.name),
      })),
      messages: chat.messages
        .reverse()
        .map((m) => ({
          direction: m.direction,
          content: m.messageType === 'TEXT' ? clean(m.content) : '[anexo]',
        })),
    });
    return { advice, source: 'OpenAI · ' + config.model, leadId: chat.leadId };
  } catch {
    return { error: 'O WOLF não conseguiu gerar. Seu rascunho foi mantido. Tente o guia local.' };
  }
}
export async function confirmAction(
  projectId: string,
  conversationId: string,
  leadId: string,
  latestId: string,
  kind: 'task' | 'note',
  text: string,
  due: string,
  nonce: string,
) {
  const { user } = await requireProjectAccess(projectId);
  if (
    !['task', 'note'].includes(kind) ||
    !text.trim() ||
    text.length > 500 ||
    !/^[-a-f0-9]{36}$/i.test(nonce)
  )
    return 'Revise os dados.';
  if (kind === 'task' && !(Date.parse(due) > Date.now())) return 'Informe uma data futura.';
  const id = createHash('sha256')
    .update(JSON.stringify([kind, projectId, conversationId, user.id, nonce]))
    .digest('hex');
  return prisma.$transaction(
    async (tx) => {
      const chat = await tx.conversation.findFirst({
        where: { id: conversationId, leadId, lead: { projectId }, instance: { projectId } },
        select: {
          messages: {
            where: { status: { not: 'ECHO_LINKED' } },
            take: 1,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true },
          },
        },
      });
      if (!chat || (chat.messages[0]?.id || '') !== latestId)
        return 'O vínculo ou a conversa mudou. Revise novamente.';
      const data = { id, userId: user.id, leadId };
      if (kind === 'task')
        await tx.task.createMany({
          data: [
            {
              ...data,
              projectId,
              dueDate: new Date(due),
              title: text.trim(),
              description: 'Retorno aprovado na Inbox · WOLF',
            },
          ],
          skipDuplicates: true,
        });
      else
        await tx.activity.createMany({
          data: [{ ...data, type: 'COMMENT', content: text.trim() }],
          skipDuplicates: true,
        });
      return 'OK';
    },
    { isolationLevel: 'Serializable' },
  );
}
