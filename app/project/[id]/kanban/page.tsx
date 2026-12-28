import { requireProjectAccess } from '@/lib/security';
import { getPipelines, getLeads, getTags, getOrigins, getLostStatuses } from '@/app/actions/crm';
import { KanbanBoard } from './kanban-board';

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export const dynamic = 'force-dynamic';

export default async function ProjectKanbanPage({ params, searchParams }: Props) {
  const { id: projectId } = await params;
  await requireProjectAccess(projectId);
  const query = await searchParams;
  const read = (key: string) => (typeof query[key] === 'string' ? query[key] : '');
  const filters = {
    owner: read('owner'),
    source: read('source'),
    period: ['7', '30', '90'].includes(read('period')) ? read('period') : '',
  };
  const [pipelines, leads, tags, origins, lostStatuses] = await Promise.all([
    getPipelines(projectId),
    getLeads(projectId, { status: 'OPEN' }),
    getTags(projectId),
    getOrigins(projectId),
    getLostStatuses(projectId),
  ]);
  return (
    <KanbanBoard
      key={JSON.stringify([projectId, read('pipeline'), filters])}
      projectId={projectId}
      initialPipelines={pipelines}
      initialLeads={leads}
      tags={tags}
      origins={origins}
      lostStatuses={lostStatuses}
      pipelineId={read('pipeline')}
      initialFilters={filters}
      now={new Date().getTime()}
    />
  );
}
