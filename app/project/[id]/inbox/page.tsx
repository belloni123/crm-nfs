import { Suspense } from 'react';
import { requireProjectAccess } from '@/lib/security';
import { getWhatsAppConversations, getWhatsAppInstances } from '@/app/actions/whatsapp';
import { connectionReady } from '@/lib/channel';
import { prisma } from '@/lib/prisma';
import { InboxPanel } from './inbox-panel';
export const dynamic = 'force-dynamic';
export default async function ProjectInboxPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const { projectRole } = await requireProjectAccess(projectId);
  const [initial, channels, leads, stages, policy, api] = await Promise.all([
    getWhatsAppConversations(projectId),
    getWhatsAppInstances(projectId),
    prisma.lead.findMany({
      where: { projectId },
      select: { id: true, name: true, phone: true },
      orderBy: { name: 'asc' },
    }),
    prisma.stage.findMany({
      where: { pipeline: { projectId } },
      select: { id: true, name: true, pipeline: { select: { name: true } } },
      orderBy: { order: 'asc' },
    }),
    prisma.sellerPolicy.findUnique({ where: { projectId }, select: { enabled: true, channelId: true } }),
    prisma.wolfConfig.findUnique({ where: { projectId }, select: { projectId: true } }),
  ]);
  return (
    <Suspense>
      <InboxPanel
        {...{
          projectId,
          initial,
          apiReady: !!(api && policy),
          autoChannel: policy?.enabled ? policy.channelId : null,
          channels,
          leads,
          stages,
          ready: connectionReady(),
          admin: projectRole === 'PROJECT_ADMIN',
        }}
      />
    </Suspense>
  );
}
