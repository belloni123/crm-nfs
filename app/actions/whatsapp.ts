'use server';
import { prisma } from '@/lib/prisma';
import { requireProjectAccess } from '@/lib/security';
import { connectionReady, evolution, lockEvent, reconcile } from '@/lib/channel';
import { randomUUID, createHash } from 'node:crypto';

const fields = { id: true, name: true, instanceName: true, status: true, type: true };
export async function getWhatsAppInstances(projectId: string) {
  await requireProjectAccess(projectId);
  return prisma.whatsAppInstance.findMany({
    where: { projectId },
    select: fields,
    orderBy: { createdAt: 'desc' },
  });
}
export async function manageChannel(
  projectId: string,
  id: string,
  action: 'create' | 'verify' | 'pair' | 'archive' | 'restore',
  name = '',
) {
  await requireProjectAccess(projectId, 'PROJECT_ADMIN');
  if (action === 'create') {
    if (!connectionReady() || !name.trim())
      return { error: 'Configure a Evolution antes de cadastrar o número.' };
    const created = await prisma.whatsAppInstance.create({
      data: {
        projectId,
        instanceName: 'nfs_' + randomUUID(),
        name: name.trim().slice(0, 80),
        status: 'PROVISIONING',
      },
      select: fields,
    });
    id = created.id;
  }
  const channel = await prisma.whatsAppInstance.findFirst({
    where: { projectId, id, type: 'WHATSAPP' },
    select: fields,
  });
  if (!channel) return { error: 'Canal não encontrado.' };
  if (action === 'archive' || action === 'restore') {
    await prisma.whatsAppInstance.update({
      where: { id },
      data: { status: action === 'archive' ? 'ARCHIVED' : 'DISCONNECTED' },
    });
    return {
      info:
        action === 'archive'
          ? 'Canal arquivado no CRM. Sessão externa preservada.'
          : 'Canal restaurado. Verifique a conexão.',
    };
  }
  if (channel.status === 'ARCHIVED' || !connectionReady()) return { error: 'Canal indisponível.' };
  try {
    const key = encodeURIComponent(channel.instanceName);
    const check = () => evolution('/instance/connectionState/' + key);
    let state = await check();
    if (
      state.status === 404 &&
      (action === 'create' || channel.status === 'PROVISIONING' || action === 'pair')
    ) {
      const result = await evolution('/instance/create', {
        instanceName: channel.instanceName,
        integration: 'WHATSAPP-BAILEYS',
        qrcode: false,
      });
      if (!result.ok)
        return { error: 'A Evolution não confirmou o cadastro. Verifique o mesmo canal antes de repetir.' };
      state = await check();
    }
    if (!state.ok || !state.data?.instance?.state)
      return { error: 'Não foi possível confirmar o estado na Evolution.' };
    if (action !== 'verify' || channel.status === 'PROVISIONING') {
      const hook = await evolution('/webhook/set/' + key, {
        webhook: {
          enabled: true,
          url: new URL('/api/webhooks/whatsapp', process.env.NEXTAUTH_URL).href,
          byEvents: false,
          base64: false,
          headers: { 'webhook-authorization': process.env.EVOLUTION_WEBHOOK_SECRET },
          events: ['CONNECTION_UPDATE', 'MESSAGES_UPSERT', 'MESSAGES_UPDATE'],
        },
      });
      if (!hook.ok) return { error: 'A Evolution não confirmou o webhook. Verifique a configuração.' };
    }
    const connected = state.data.instance.state === 'open';
    await prisma.whatsAppInstance.updateMany({
      where: { id, status: { not: 'ARCHIVED' } },
      data: { status: connected ? 'CONNECTED' : 'DISCONNECTED' },
    });
    if (connected || action === 'verify')
      return { info: connected ? 'Sessão conectada.' : 'Sessão desconectada.' };
    const qr = await evolution('/instance/connect/' + key);
    const image = qr.data?.base64;
    if (!qr.ok || typeof image !== 'string' || !image.startsWith('data:image/png;base64,'))
      return { error: 'QR indisponível. Verifique o estado ou solicite outro código.' };
    return { qr: image, channelId: id };
  } catch {
    return { error: 'Sem confirmação da Evolution. Verifique o canal antes de repetir.' };
  }
}

const person = {
  id: true,
  name: true,
  phone: true,
  company: true,
  origin: { select: { name: true } },
  assignedUser: { select: { name: true } },
  pipelineEntries: {
    select: { status: true, stage: { select: { name: true } }, pipeline: { select: { name: true } } },
  },
};
export async function getWhatsAppConversations(projectId: string) {
  await requireProjectAccess(projectId);
  return prisma.conversation.findMany({
    where: { instance: { projectId } },
    orderBy: { lastMessageAt: 'desc' },
    include: {
      instance: { select: fields },
      lead: { select: person },
      messages: {
        where: { status: { not: 'ECHO_LINKED' } },
        select: { id: true, content: true, direction: true, status: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
      },
    },
  });
}
export async function getWhatsAppMessages(projectId: string, conversationId: string, before?: string) {
  await requireProjectAccess(projectId);
  const { instanceId } = await prisma.conversation.findFirstOrThrow({
    where: { id: conversationId, instance: { projectId } },
    select: { instanceId: true },
  });
  if (
    before &&
    !(await prisma.message.findFirst({ where: { id: before, conversationId }, select: { id: true } }))
  )
    throw Error('Página inválida.');
  const rows = await prisma.message.findMany({
    where: { conversationId, status: { not: 'ECHO_LINKED' }, conversation: { instance: { projectId } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 40,
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
  });
  const receipts = await prisma.channelReceipt.findMany({
    where: { instanceId, remoteId: { in: rows.flatMap((m) => (m.remoteId ? [m.remoteId] : [])) } },
    select: { remoteId: true },
  });
  const verified = new Set(receipts.map((x) => x.remoteId));
  return rows.reverse().map((m) => ({ ...m, confirmed: !!m.remoteId && verified.has(m.remoteId) }));
}
export async function sendWhatsAppMessage(
  projectId: string,
  conversationId: string,
  content: string,
  nonce: string,
  media?: string,
) {
  const { user } = await requireProjectAccess(projectId);
  const chat = await prisma.conversation.findFirst({
    where: { id: conversationId, instance: { projectId, type: 'WHATSAPP', status: 'CONNECTED' } },
    include: { instance: { select: fields } },
  });
  if (!chat || !connectionReady()) return 'BLOCKED';
  if (!chat.remoteJid || !/^\d{8,15}@s\.whatsapp\.net$/.test(chat.remoteJid)) return 'UNVERIFIED';
  if (!content.trim() || content.length > 4096 || !/^[-a-f0-9]{36}$/i.test(nonce)) return 'INVALID';
  const match = media?.match(
    /^data:(image\/(?:jpeg|png|webp)|audio\/(?:mpeg|wav|ogg|mp4)|application\/pdf);base64,([a-zA-Z0-9+/=]+)$/,
  );
  if (media && (!match || match[2].length > 6990508)) return 'INVALID';
  const mime = match?.[1];
  const kind = mime?.startsWith('image') ? 'image' : mime?.startsWith('audio') ? 'audio' : 'document';
  const id = createHash('sha256')
    .update(JSON.stringify([projectId, user.id, conversationId, nonce]))
    .digest('hex');
  const stored = await prisma.message.createMany({
    data: [
      {
        id,
        conversationId,
        content,
        status: 'SENDING',
        messageType: media ? kind.toUpperCase() : 'TEXT',
        direction: 'OUTBOUND',
        mediaUrl: media,
      },
    ],
    skipDuplicates: true,
  });
  if (!stored.count) return (await prisma.message.findUnique({ where: { id } }))?.status || 'UNKNOWN';
  const number = chat.remoteJid.split('@')[0];
  const payload = match
    ? { number, mediatype: kind, mimetype: mime, media: match[2], fileName: content }
    : { number, text: content };
  let status = 'UNKNOWN';
  try {
    const res = await evolution(
      '/message/' + (media ? 'sendMedia' : 'sendText') + '/' + encodeURIComponent(chat.instance.instanceName),
      payload,
    );
    const remoteId = res.data?.key?.id;
    if (res.ok && typeof remoteId === 'string' && remoteId) {
      return await prisma.$transaction(async (tx) => {
        await lockEvent(tx, chat.instanceId, remoteId);
        const result = await reconcile(tx, chat.instanceId, remoteId, 'ACCEPTED');
        // A mensagem do aparelho pode chegar antes da confirmação REST.
        await tx.message.update({
          where: { id },
          data: result.message ? { status: 'ECHO_LINKED', remoteId } : { status: result.status, remoteId },
        });
        await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: new Date() } });
        return result.status;
      });
    }
    if ([400, 401, 403, 404, 413, 422, 429].includes(res.status)) status = 'FAILED';
  } catch {
    status = 'UNKNOWN';
  }
  await prisma.message.updateMany({ where: { id, status: 'SENDING' }, data: { status } });
  return status;
}
export async function associateLeadToConversation(
  projectId: string,
  conversationId: string,
  leadId: string | null,
) {
  await requireProjectAccess(projectId);

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { instance: true },
  });

  if (!conversation || conversation.instance.projectId !== projectId) {
    throw new Error('Conversa não encontrada.');
  }

  if (leadId) {
    // Valida que o lead pertence ao projeto
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
    });
    if (!lead || lead.projectId !== projectId) {
      throw new Error('Lead inválido ou não pertence a este projeto.');
    }
  }

  const updatedConversation = await prisma.conversation.update({
    where: { id: conversationId },
    data: { leadId },
    include: {
      lead: {
        select: { id: true, name: true, phone: true, company: true },
      },
    },
  });

  return updatedConversation;
}

export async function startWhatsAppConversation(projectId: string, leadId: string, channelId?: string) {
  await requireProjectAccess(projectId);

  // 1. Busca o lead e valida
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
  });

  if (!lead || lead.projectId !== projectId) {
    throw new Error('Lead não encontrado.');
  }

  if (!lead.phone) {
    return { success: false, message: 'Este lead não possui telefone cadastrado.' };
  }

  const cleanPhone = lead.phone.replace(/\D/g, '');
  if (!cleanPhone) {
    return { success: false, message: 'Telefone do lead inválido.' };
  }

  const channels = await prisma.whatsAppInstance.findMany({
    select: fields,
    where: {
      projectId,
      id: channelId,
      status: 'CONNECTED',
      type: 'WHATSAPP',
    },
  });

  if (channels.length > 1) return { success: false, message: 'Escolha um canal.', channels };
  const instance = channels[0];
  if (!instance) {
    return {
      success: false,
      message:
        'Nenhuma conexão de WhatsApp ativa neste projeto. Vá em Configurações > Conexões WhatsApp para conectar.',
    };
  }

  const number =
    !lead.phone.trim().startsWith('+') && /^\d{10,11}$/.test(cleanPhone) ? '55' + cleanPhone : cleanPhone;
  if (!/^\d{8,15}$/.test(number)) return { success: false, message: 'Revise o telefone do lead.' };
  const chat = await prisma.conversation.upsert({
    where: { whatsappId_instanceId: { whatsappId: number, instanceId: instance.id } },
    create: {
      whatsappId: number,
      name: lead.name,
      instanceId: instance.id,
      leadId,
      remoteJid: number + '@s.whatsapp.net',
    },
    update: {},
  });
  if (chat.leadId && chat.leadId !== leadId)
    return { success: false, message: 'Telefone vinculado a outro lead. Revise a conversa.' };
  await prisma.conversation.update({
    where: { id: chat.id, OR: [{ leadId: null }, { leadId }] },
    data: { leadId, remoteJid: number + '@s.whatsapp.net' },
  });
  return { success: true, conversationId: chat.id };
}
