'use server';
import { requireSuperadmin } from '@/lib/security';
import { hasFullAI, teamCalls } from '@/lib/ai-access';
import { prisma } from '@/lib/prisma';
import { projectCap, providerFor } from '@/lib/seller-providers';
import { dayStart, projectLock } from '@/lib/seller';

export async function getLimits() {
  const user = await requireSuperadmin();
  if (!(await hasFullAI(user))) throw Error('Acesso restrito');
  const createdAt = { gte: dayStart() };
  const [projects, shared] = await Promise.all([
    prisma.project.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        sellerPolicy: { select: { dailyLimit: true } },
        wolfConfig: { select: { model: true } },
        _count: { select: { sellerRuns: { where: { createdAt, ...teamCalls } } } },
      },
    }),
    prisma.sellerRun.count({ where: { createdAt, eventId: { startsWith: 'groq:' } } }),
  ]);
  return {
    shared,
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      provider: providerFor(p.wolfConfig?.model),
      used: p._count.sellerRuns,
      limit: p.sellerPolicy?.dailyLimit ?? projectCap,
    })),
  };
}
export async function changeLimit(projectId: string, limit: number, previous: number) {
  const user = await requireSuperadmin();
  if (!(await hasFullAI(user))) throw Error('Acesso restrito');
  if (!Number.isInteger(limit) || limit < 0 || limit > 500 || !projectId) throw Error('Cota inválida');
  return prisma.$transaction(async (tx) => {
    await projectLock(tx, projectId);
    const current = await tx.sellerPolicy.findUnique({ where: { projectId } });
    if ((current?.dailyLimit ?? projectCap) !== previous) return false;
    await tx.sellerPolicy.upsert({
      where: { projectId },
      create: { projectId, dailyLimit: limit, enabled: false },
      update: {
        dailyLimit: limit,
        ...(limit === 0 ? { enabled: false, tested: false, version: { increment: 1 } } : {}),
      },
    });
    return true;
  });
}
