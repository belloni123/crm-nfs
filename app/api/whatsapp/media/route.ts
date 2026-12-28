import { resolveProjectAccess } from '@/lib/security';
import { prisma } from '@/lib/prisma';
import { messageMedia } from '@/lib/wa-media';

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const projectId = params.get('project'),
    id = params.get('message');
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  const missing = () => new Response(null, { status: 404, headers });
  if (!projectId || !id || !(await resolveProjectAccess(projectId)).granted) return missing();
  const m = await prisma.message.findFirst({
    where: { id, messageType: { in: ['IMAGE', 'AUDIO'] }, conversation: { instance: { projectId } } },
    select: {
      mediaUrl: true,
      messageType: true,
      remoteId: true,
      conversation: { select: { instance: { select: { instanceName: true } } } },
    },
  });
  if (!m) return missing();
  const file = await messageMedia(m, m.conversation.instance.instanceName).catch(() => null);
  if (!file) return missing();
  return new Response(new Uint8Array(file.bytes), { headers: { ...headers, 'Content-Type': file.type } });
}
