import { prisma } from './prisma';
import { opportunityFilters } from './opportunity';

export async function projectOpportunityFilters(projectId: string) {
  const stages = await prisma.stage.findMany({
    where: { pipeline: { projectId } },
    select: { id: true, name: true },
  });
  return opportunityFilters(stages);
}
