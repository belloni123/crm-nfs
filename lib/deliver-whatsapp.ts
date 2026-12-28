import { prisma } from './prisma';
import { evolution, lockEvent, reconcile } from './channel';
export async function deliverStored(
  id: string,
  conversationId: string,
  chat: { instanceId: string; instance: { instanceName: string } },
  payload: object,
  media: boolean | 'voice' = false,
) {
  let status = 'UNKNOWN';
  try {
    const res = await evolution(
      '/message/' +
        (media === 'voice' ? 'sendWhatsAppAudio' : media ? 'sendMedia' : 'sendText') +
        '/' +
        encodeURIComponent(chat.instance.instanceName),
      payload,
    );
    const remoteId = res.data?.key?.id;
    if (res.ok && typeof remoteId === 'string' && remoteId) {
      return await prisma.$transaction(async (tx) => {
        await lockEvent(tx, chat.instanceId, remoteId);
        const result = await reconcile(tx, chat.instanceId, remoteId, 'ACCEPTED');
        if (media && result.message && result.message.conversationId === conversationId) {
          const stored = await tx.message.findUniqueOrThrow({
            where: { id },
            select: { mediaUrl: true, messageType: true, content: true },
          });
          await tx.message.update({ where: { id: result.message.id }, data: stored });
        }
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
