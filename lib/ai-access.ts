import type { CRMUser } from './security';
import { prisma } from './prisma';

export const ownerPrefix = 'groq:owner:';
export const teamCalls = { NOT: { eventId: { startsWith: ownerPrefix } } };
export async function hasFullAI(user?: CRMUser) {
  if (
    !user ||
    user.role !== 'SUPERADMIN' ||
    !process.env.CRM_AI_OWNER_ID ||
    user.id !== process.env.CRM_AI_OWNER_ID
  )
    return false;
  return !!(await prisma.user.findFirst({
    where: { id: user.id, role: 'SUPERADMIN' },
    select: { id: true },
  }));
}
