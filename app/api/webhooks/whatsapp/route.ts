import { prisma } from '@/lib/prisma';
import { lockEvent, reconcile, statusFor } from '@/lib/channel';
import { timingSafeEqual } from 'node:crypto';
import { escalation } from '@/lib/seller';
import { autoReply } from '@/lib/auto-reply';
import { after, NextResponse } from 'next/server';

const reply = (status = 200) => NextResponse.json({ success: status === 200 }, { status });
export async function POST(request: Request) {
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim();
  if (!secret) return reply(503);
  const token = Buffer.from(
    (
      request.headers.get('webhook-authorization') ||
      request.headers.get('authorization') ||
      request.headers.get('apikey') ||
      ''
    ).replace(/^Bearer\s+/i, ''),
  );
  if (token.length !== Buffer.byteLength(secret) || !timingSafeEqual(token, Buffer.from(secret)))
    return reply(401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.instance !== 'string' || !body.data) return reply(400);
  const event = String(body.event || 'messages.upsert')
    .toLowerCase()
    .replaceAll('_', '.');
  try {
    const channel = await prisma.whatsAppInstance.findUnique({
      where: { instanceName: body.instance },
      select: { id: true, status: true, projectId: true },
    });
    if (!channel) return reply(404);
    const instanceId = channel.id;
    if (event === 'connection.update') {
      const state = body.data.state;
      if (['open', 'close', 'connecting'].includes(state))
        await prisma.whatsAppInstance.updateMany({
          where: { id: instanceId, status: { not: 'ARCHIVED' } },
          data: {
            status: state === 'open' ? 'CONNECTED' : state === 'connecting' ? 'CONNECTING' : 'DISCONNECTED',
          },
        });
      return reply();
    }
    if (!['messages.upsert', 'messages.update', 'send.message'].includes(event)) return reply();
    for (const item of Array.isArray(body.data) ? body.data : [body.data]) {
      const key = item?.key;
      const remoteId = key?.id ?? item?.keyId ?? item?.id;
      if (typeof remoteId !== 'string' || !remoteId || remoteId.length > 300) return reply(400);
      if (event === 'messages.update') {
        const status = statusFor(item.update?.status ?? item.status);
        if (status && key?.fromMe !== false && item.fromMe !== false)
          await prisma.$transaction(async (tx) => {
            await lockEvent(tx, instanceId, remoteId);
            await reconcile(tx, instanceId, remoteId, status);
          });
        continue;
      }
      const jid = key?.remoteJid;
      if (typeof jid !== 'string' || typeof key.fromMe !== 'boolean') return reply(400);
      if (!/^\d+@(lid|s\.whatsapp\.net)$/.test(jid)) continue;
      const phone = jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : null;
      const whatsappId = phone || jid;
      const m = item.message?.ephemeralMessage?.message || item.message;
      const media = ['image', 'document', 'video', 'audio'].find((k) => m?.[k + 'Message']);
      const part = media ? m[media + 'Message'] : null;
      const content =
        typeof m === 'string'
          ? m
          : (m?.conversation ??
            m?.extendedTextMessage?.text ??
            part?.caption ??
            part?.fileName ??
            (media ? '[' + media.toUpperCase() + ']' : null));
      if (typeof content !== 'string' && !m) continue;
      const name = !key.fromMe && typeof item.pushName === 'string' ? item.pushName.trim().slice(0, 100) : '';
      const received = await prisma.$transaction(async (tx) => {
        await lockEvent(tx, instanceId, remoteId);
        if (await tx.message.findFirst({ where: { remoteId, conversation: { instanceId } } })) return;
        const match = phone
          ? await tx.lead.findMany({
              where: { projectId: channel.projectId, phone },
              select: { id: true },
              take: 2,
            })
          : [];
        const chat = await tx.conversation.upsert({
          where: { whatsappId_instanceId: { whatsappId, instanceId } },
          create: {
            whatsappId,
            remoteJid: jid,
            name: name || whatsappId,
            instanceId,
            leadId: match.length === 1 ? match[0].id : null,
          },
          update: { remoteJid: jid, lastMessageAt: new Date(), ...(name ? { name } : {}) },
        });
        const status = key.fromMe
          ? (await reconcile(tx, instanceId, remoteId, 'ACCEPTED')).status
          : 'DELIVERED';
        const message = await tx.message.create({
          data: {
            remoteId,
            conversationId: chat.id,
            direction: key.fromMe ? 'OUTBOUND' : 'INBOUND',
            content: typeof content === 'string' && content ? content : '[Conteúdo não suportado]',
            messageType: media?.toUpperCase() || 'TEXT',
            mediaUrl: typeof part?.url === 'string' && part.url.startsWith('https://') ? part.url : null,
            senderName: name || null,
            status,
          },
        });
        if (key.fromMe || event !== 'messages.upsert' || typeof content !== 'string') return;
        const reason = escalation(content);
        if (reason) {
          await tx.conversation.update({
            where: { id: chat.id },
            data: { sellerPaused: true, ...(reason === 'OPTOUT' ? { sellerOptOut: true } : {}) },
          });
          return;
        }
        const stamp = Number(item.messageTimestamp);
        const age = Date.now() - (stamp > 1e12 ? stamp : stamp * 1000);
        if (
          media ||
          !phone ||
          !Number.isFinite(age) ||
          age > 120000 ||
          age < -30000 ||
          channel.status !== 'CONNECTED' ||
          chat.sellerPaused ||
          chat.sellerOptOut
        )
          return;
        const policy = await tx.sellerPolicy.findFirst({
          where: { projectId: channel.projectId, enabled: true, channelId: instanceId },
        });
        if (policy)
          return {
            projectId: channel.projectId,
            conversationId: chat.id,
            eventId: message.id,
            version: policy.version,
          };
      });
      if (received) {
        const job = async () => {
          try {
            await autoReply(received);
          } catch {
            console.error('Falha ao processar Meu Vendedor');
          }
        };
        if (process.env.CRM_TEST_MODE === 'true') await job();
        else after(job);
      }
    }
    return reply();
  } catch {
    console.error('Falha ao processar evento WhatsApp');
    return reply(500);
  }
}
