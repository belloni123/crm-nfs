import type { Prisma } from '@prisma/client';
export function connectionReady() {
  return ['EVOLUTION_API_URL', 'EVOLUTION_API_KEY', 'EVOLUTION_WEBHOOK_SECRET', 'NEXTAUTH_URL'].every(
    (k) => !!process.env[k]?.trim(),
  );
}
export async function evolution(path: string, body?: object) {
  if (!connectionReady()) throw Error('Configuração incompleta');
  const response = await fetch(process.env.EVOLUTION_API_URL!.replace(/\/$/, '') + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    redirect: 'error',
    headers: { apikey: process.env.EVOLUTION_API_KEY!, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  return { status: response.status, ok: response.ok, data: await response.json().catch(() => null) };
}
export function statusFor(v: unknown) {
  switch (String(v).toUpperCase()) {
    case '2':
    case 'SERVER_ACK':
      return 'ACCEPTED';
    case '3':
    case 'DELIVERY_ACK':
    case 'DELIVERED':
      return 'DELIVERED';
    case '4':
    case '5':
    case 'READ':
    case 'PLAYED':
      return 'READ';
    default:
      return null;
  }
}
export function advance(a: string, b: string) {
  const states = ['ACCEPTED', 'DELIVERED', 'READ'];
  return states.indexOf(a) > states.indexOf(b) ? a : b;
}
export async function lockEvent(tx: Prisma.TransactionClient, instance: string, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${instance + ':' + id}, 0))`;
}
export async function reconcile(
  tx: Prisma.TransactionClient,
  instanceId: string,
  remoteId: string,
  incoming: string,
) {
  const where = { instanceId_remoteId: { instanceId, remoteId } };
  const prior = await tx.channelReceipt.findUnique({ where });
  const status = advance(prior?.status || '', incoming);
  await tx.channelReceipt.upsert({ where, create: { instanceId, remoteId, status }, update: { status } });
  const message = await tx.message.findFirst({
    where: { remoteId, conversation: { instanceId }, direction: 'OUTBOUND' },
  });
  if (message)
    await tx.message.update({ where: { id: message.id }, data: { status: advance(message.status, status) } });
  return { message, status };
}
