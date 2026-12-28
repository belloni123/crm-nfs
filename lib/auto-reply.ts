import { prisma } from './prisma';
import { generate, markRun, projectLock, escalation } from './seller';
import { opportunityStatus } from './opportunity';
import { connectionReady } from './channel';
import { deliverStored } from './deliver-whatsapp';
import type { Prisma } from '@prisma/client';

type Job = { eventId: string; version: number; conversationId: string; projectId: string };
async function eligible(tx: Prisma.TransactionClient, j: Job) {
  const { projectId, version, conversationId, eventId } = j;
  const policy = await tx.sellerPolicy.findFirst({
    where: { projectId, enabled: true, version, tested: true },
  });
  if (!policy?.channelId || !connectionReady()) return;
  const chat = await tx.conversation.findFirst({
    where: {
      id: conversationId,
      sellerPaused: false,
      sellerOptOut: false,
      instanceId: policy.channelId,
      instance: { projectId, status: 'CONNECTED', type: 'WHATSAPP' },
    },
    include: {
      instance: { select: { instanceName: true } },
      lead: {
        select: {
          projectId: true,
          pipelineEntries: { select: { status: true, stage: { select: { name: true } } } },
        },
      },
      messages: {
        select: {
          id: true,
          status: true,
          direction: true,
          createdAt: true,
          messageType: true,
          content: true,
        },
        where: { status: { not: 'ECHO_LINKED' } },
        take: 5,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
    },
  });
  if (
    !chat ||
    !/^\d{8,15}@s\.whatsapp\.net$/.test(chat.remoteJid || '') ||
    chat.whatsappId + '@s.whatsapp.net' !== chat.remoteJid
  )
    return;
  if (
    chat.lead &&
    (chat.lead.projectId !== projectId ||
      chat.lead.pipelineEntries.some((e) => opportunityStatus(e.status, e.stage.name) !== 'OPEN'))
  )
    return;
  const last = chat.messages[0];
  if (
    last?.id !== eventId ||
    last.direction !== 'INBOUND' ||
    last.messageType !== 'TEXT' ||
    escalation(last.content) ||
    Date.now() - last.createdAt.getTime() > 120000
  )
    return;
  return chat;
}

export async function autoReply(j: Job) {
  const { eventId, conversationId, projectId } = j;
  const chat = await eligible(prisma, j);
  if (!chat) return;
  if (
    await prisma.message.findFirst({
      where: { conversationId, direction: 'OUTBOUND', createdAt: { gte: new Date(Date.now() - 30000) } },
    })
  )
    return;
  const history = chat.messages
    .slice(1)
    .reverse()
    .filter((m) => m.messageType === 'TEXT' && ['SENT', 'ACCEPTED', 'DELIVERED', 'READ'].includes(m.status))
    .map((m) => (m.direction === 'INBOUND' ? 'Cliente — ' : 'Vendedor — ') + m.content);
  const output = await generate(
    projectId,
    chat.messages[0].content,
    'AUTO',
    eventId,
    conversationId,
    history,
    j.version,
  );
  if (!('text' in output)) {
    // A pergunta precisa de revisão ou a API está indisponível.
    await prisma.$transaction(async (tx) => {
      await projectLock(tx, projectId);
      const run = await tx.sellerRun.findUnique({ where: { eventId } });
      if (run && !['FAILED', 'REVIEW'].includes(run.status)) return;
      if (await eligible(tx, j))
        await tx.conversation.updateMany({
          where: { id: conversationId, instance: { projectId } },
          data: { sellerPaused: true },
        });
    });
    return;
  }
  const id = 'seller-' + eventId;
  const fresh = await prisma.$transaction(async (tx) => {
    await projectLock(tx, projectId);
    await tx.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id"=${conversationId} FOR UPDATE`;
    const now = await eligible(tx, j);
    if (!now || now.remoteJid !== chat.remoteJid || now.leadId !== chat.leadId) return;
    await tx.message.create({
      data: {
        id,
        conversationId,
        content: output.text,
        direction: 'OUTBOUND',
        senderName: 'Meu Vendedor',
        status: 'SENDING',
      },
    });
    return now;
  });
  if (!fresh) return markRun(eventId, 'REVIEW');
  const result = await deliverStored(id, conversationId, fresh, {
    number: fresh.whatsappId,
    text: output.text,
  });
  await markRun(eventId, result);
  if (!['ACCEPTED', 'DELIVERED', 'READ'].includes(result))
    await prisma.conversation.updateMany({
      where: { id: conversationId, instance: { projectId } },
      data: { sellerPaused: true },
    });
}
