'use server';
import { createHash } from 'node:crypto';
import { requireProjectAccess } from '@/lib/security';
import { prisma } from '@/lib/prisma';
import { generate, contextFor, escalation } from '@/lib/seller';
import { localGuide } from '@/lib/wolf';

const history = {
  where: { status: { in: ['ACCEPTED', 'SENT', 'DELIVERED', 'READ'] } },
  orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  take: 10,
  select: { id: true, direction: true, messageType: true, content: true },
};
export async function suggest(
  projectId: string,
  conversationId: string,
  alternate: boolean,
  expected: string,
  useApi = false,
) {
  await requireProjectAccess(projectId);
  const chat = await prisma.conversation.findFirst({
    where: { id: conversationId, instance: { projectId } },
    include: {
      messages: history,
      lead: { select: { projectId: true } },
    },
  });
  if (!chat || (chat.lead && chat.lead.projectId !== projectId)) return { error: 'Conversa indisponível.' };
  const latest = await prisma.message.findFirst({
    where: { conversationId, status: { not: 'ECHO_LINKED' } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  if ((latest?.id || '') !== expected) return { error: 'A conversa mudou. Atualize a sugestão.' };
  const inbound = chat.messages.find((m) => m.direction === 'INBOUND' && m.messageType === 'TEXT');
  const question = inbound?.content || '';
  const advice = localGuide(question, alternate);
  if (chat.sellerOptOut || escalation(question) === 'OPTOUT')
    return { error: 'Pedido de descadastro. Não insista no contato.' };
  if (useApi) {
    const r = await generate(
      projectId,
      question,
      'SUGGEST',
      undefined,
      chat.id,
      chat.messages
        .filter((m) => m.id !== inbound?.id)
        .slice(0, 4)
        .reverse()
        .filter((x) => x.messageType === 'TEXT')
        .map((x) => x.direction + ' — ' + x.content),
    );
    if (!('text' in r)) return { error: r.error || 'Sem resposta disponível.' };
    return { advice: { ...advice, message: r.text }, source: 'OpenAI · ' + r.source, leadId: chat.leadId };
  }
  const ref = (await contextFor(projectId, question))[0];
  if (ref) advice.privateTip += ' Base do projeto · ' + ref.source + ' — ' + ref.body.slice(0, 220);
  return { advice, source: 'Guia local', leadId: chat.leadId };
}
export async function confirmAction(
  projectId: string,
  conversationId: string,
  leadId: string,
  latestId: string,
  kind: 'task' | 'note',
  text: string,
  due: string,
  nonce: string,
) {
  const { user } = await requireProjectAccess(projectId);
  if (
    !['task', 'note'].includes(kind) ||
    !text.trim() ||
    text.length > 500 ||
    !/^[-a-f0-9]{36}$/i.test(nonce)
  )
    return 'Revise os dados.';
  if (kind === 'task' && !(Date.parse(due) > Date.now())) return 'Informe uma data futura.';
  const id = createHash('sha256')
    .update(JSON.stringify([kind, projectId, conversationId, user.id, nonce]))
    .digest('hex');
  return prisma.$transaction(
    async (tx) => {
      const chat = await tx.conversation.findFirst({
        where: { id: conversationId, leadId, lead: { projectId }, instance: { projectId } },
        select: {
          messages: {
            where: { status: { not: 'ECHO_LINKED' } },
            take: 1,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true },
          },
        },
      });
      if (!chat || (chat.messages[0]?.id || '') !== latestId)
        return 'O vínculo ou a conversa mudou. Revise novamente.';
      const data = { id, userId: user.id, leadId };
      if (kind === 'task')
        await tx.task.createMany({
          data: [
            {
              ...data,
              projectId,
              dueDate: new Date(due),
              title: text.trim(),
              description: 'Retorno aprovado na Inbox · Meu Vendedor',
            },
          ],
          skipDuplicates: true,
        });
      else
        await tx.activity.createMany({
          data: [{ ...data, type: 'COMMENT', content: text.trim() }],
          skipDuplicates: true,
        });
      return 'OK';
    },
    { isolationLevel: 'Serializable' },
  );
}
