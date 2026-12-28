import React from 'react';
import { requireProjectAccess } from '@/lib/security';
import { 
  getLeads, 
  getTags, 
  getOrigins, 
  getLostStatuses,
  getPipelines,
  getProjectMembers
} from '@/app/actions/crm';
import { LeadsList } from './leads-list';

interface Props {
  searchParams: Promise<{ status?: string }>;
  params: Promise<{ id: string }>;
}

export const dynamic = 'force-dynamic';

export default async function ProjectLeadsPage({ params, searchParams }: Props) {
  const { id: projectId } = await params;
  
  // 1. Valida acesso ao projeto
  await requireProjectAccess(projectId);

  // 2. Busca dados no lado do servidor
  const { status } = await searchParams;
  const initialStatus = status === 'WON' || status === 'LOST' ? status : 'OPEN';
  const leads = await getLeads(projectId, { status: initialStatus });
  const tags = await getTags(projectId);
  const origins = await getOrigins(projectId);
  const lostStatuses = await getLostStatuses(projectId);
  const pipelines = await getPipelines(projectId);
  const members = await getProjectMembers(projectId);

  return (
    <LeadsList
      key={initialStatus}
      initialStatus={initialStatus}
      projectId={projectId}
      initialLeads={leads as any}
      tags={tags}
      origins={origins}
      lostStatuses={lostStatuses}
      pipelines={pipelines as any}
      members={members as any}
    />
  );
}
