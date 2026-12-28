import { redirect } from 'next/navigation';
import { getSession, type CRMUser } from '@/lib/security';
import { hasFullAI } from '@/lib/ai-access';
import { getLimits } from '@/app/actions/ai-limits';
import { Limits } from './limits';
export const dynamic = 'force-dynamic';
export default async function AIPage() {
  const session = await getSession();
  if (!(await hasFullAI(session?.user as CRMUser | undefined))) redirect('/acesso-negado?reason=admin');
  return <Limits initial={await getLimits()} />;
}
