import { requireProjectAccess } from '@/lib/security';
import { prisma } from '@/lib/prisma';
import { Dashboard } from './dashboard';

export const dynamic = 'force-dynamic';

export default async function ProjectDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  await requireProjectAccess(projectId);
  const [leads, pipelines, tasks] = await Promise.all([
    prisma.lead.findMany({
      where: { projectId },
      select: {
        id: true,
        createdAt: true,
        assignedUserId: true,
        originId: true,
        origin: { select: { name: true } },
        assignedUser: { select: { name: true, email: true } },
        pipelineEntries: {
          where: { pipeline: { projectId } },
          select: {
            stageId: true,
            stage: { select: { name: true } },
            status: true,
            value: true,
            lostStatus: { select: { reason: true } },
          },
        },
      },
    }),
    prisma.pipeline.findMany({
      where: { projectId },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        stages: { orderBy: { order: 'asc' }, select: { id: true, name: true, color: true } },
      },
    }),
    prisma.task.findMany({
      where: { projectId, status: { in: ['IN_PROGRESS', 'PENDING'] } },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      select: { id: true, title: true, dueDate: true, leadId: true, lead: { select: { name: true } } },
    }),
  ]);
  return (
    <Dashboard
      projectId={projectId}
      leads={leads}
      pipelines={pipelines}
      tasks={tasks}
      now={new Date().getTime()}
    />
  );
}
