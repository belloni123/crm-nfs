'use server';
import { createHash } from 'node:crypto';
import { requireProjectAccess } from '@/lib/security';
import { prisma } from '@/lib/prisma';
import type { Provider } from '@/lib/seller-providers';
import { generate, contextFor, escalation, localSeller, localReply } from '@/lib/seller';
import { guide, actions, type Goal } from '@/lib/coach';
import { messageMedia } from '@/lib/wa-media';
import { transcribeApi, transcribeLocal } from '@/lib/coach-audio';
import { decryptWebhookHeaders } from '@/lib/webhooks';
import { markRun, reserveSellerCall } from '@/lib/seller';
import { randomUUID } from 'node:crypto';

const history = {
  where: { status: { in: ['ACCEPTED', 'SENT', 'DELIVERED', 'READ'] } },
  orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  take: 18,
  select: { id: true, direction: true, messageType: true, content: true },
};
async function loadThread(projectId: string, conversationId: string, expected: string) {
  const access = await requireProjectAccess(projectId);
  const chat = await prisma.conversation.findFirst({
    where: { id: conversationId, instance: { projectId }, OR: [{ leadId: null }, { lead: { projectId } }] },
    select: {
      sellerOptOut: true,
      leadId: true,
      messages: history,
      instance: { select: { instanceName: true } },
    },
  });
  if (!chat || chat.sellerOptOut) return null;
  const last = await prisma.message.findFirst({
    where: { conversationId, status: { not: 'ECHO_LINKED' } },
    orderBy: history.orderBy,
    select: { id: true },
  });
  if ((last?.id || '') !== expected) return null;
  return { ...chat, actor: access.user, local: localSeller(projectId, access.user.id) };
}
const changed = 'A conversa mudou ou está indisponível. Atualize antes de tentar novamente.';
export async function canUseDraft(
  projectId: string,
  conversationId: string,
  expected: string,
  leadId: string | null,
) {
  const thread = await loadThread(projectId, conversationId, expected);
  return !!thread && thread.leadId === leadId;
}
export async function transcribeVoice(
  projectId: string,
  conversationId: string,
  expected: string,
  messageId: string,
  cloud: boolean,
) {
  const chat = await loadThread(projectId, conversationId, expected);
  if (
    !chat ||
    !chat.messages.some((m) => m.direction === 'INBOUND' && m.messageType === 'AUDIO' && m.id === messageId)
  )
    return { error: changed };
  if (
    chat.messages.some(
      (m) => m.direction === 'INBOUND' && m.messageType === 'TEXT' && escalation(m.content) === 'OPTOUT',
    )
  )
    return { error: 'Contato interrompido.' };
  if (typeof cloud !== 'boolean' || (!cloud && !process.env.SELLER_WHISPER_MODEL))
    return { error: 'Transcrição local indisponível.' };
  const m = await prisma.message.findFirst({
    where: {
      id: messageId,
      conversationId,
      direction: 'INBOUND',
      messageType: 'AUDIO',
      conversation: { instance: { projectId } },
    },
    select: { mediaUrl: true, remoteId: true, messageType: true },
  });
  const audio = m && (await messageMedia(m, chat.instance.instanceName).catch(() => null));
  if (!audio || audio.bytes.length > 5242880)
    return { error: 'Áudio indisponível ou maior que 5 MB. Você pode digitar o trecho.' };
  let event = '';
  try {
    let text = '';
    if (!cloud) text = await transcribeLocal(audio.bytes);
    else {
      const policy = await prisma.sellerPolicy.findUnique({ where: { projectId } });
      if (!policy) return { error: 'Configure a API do projeto.' };
      const id = randomUUID();
      const key = await reserveSellerCall(projectId, policy.version, id, conversationId);
      if (typeof key === 'object') return key;
      if (!key) return { error: 'Confira a conexão e o limite diário.' };
      event = id;
      text = await transcribeApi(audio.bytes, audio.type, decryptWebhookHeaders(key).key);
      await markRun(id, text ? 'TRANSCRIBED' : 'REVIEW');
    }
    if (!(await loadThread(projectId, conversationId, expected))) return { error: changed };
    return text && text.length <= 1400
      ? { text }
      : { error: 'Não foi possível usar a transcrição. Digite o trecho principal.' };
  } catch {
    if (event) await markRun(event, 'FAILED');
    return { error: 'Não consegui transcrever o áudio. Revise a conexão ou digite o trecho principal.' };
  }
}
export async function suggest(
  projectId: string,
  conversationId: string,
  alternate: boolean,
  expected: string,
  useApi: boolean | 'local' = false,
  goal: Goal = 'reply',
  draft = '',
  transcript = '',
  audioId = '',
  provider: Provider = 'OpenAI',
) {
  if (
    typeof goal !== 'string' ||
    !Object.hasOwn(actions, goal) ||
    typeof alternate !== 'boolean' ||
    (typeof useApi !== 'boolean' && useApi !== 'local') ||
    typeof draft !== 'string' ||
    typeof transcript !== 'string' ||
    draft.length > 1400 ||
    transcript.length > 1400
  )
    return { error: 'Revise os campos. Use até 1.400 caracteres.' };
  const chat = await loadThread(projectId, conversationId, expected);
  if (!chat) return { error: changed };
  const incoming = chat.messages.filter((m) => m.direction === 'INBOUND');
  if (incoming.some((m) => m.messageType === 'TEXT' && escalation(m.content) === 'OPTOUT'))
    return { error: 'Pedido de descadastro. Não insista no contato.' };
  if (goal === 'rewrite' && !draft.trim()) return { error: 'Digite seu rascunho primeiro.' };
  if (
    goal === 'audio' &&
    (!transcript.trim() || !incoming.some((m) => m.id === audioId && m.messageType === 'AUDIO'))
  )
    return { error: 'Selecione um áudio recebido e revise a transcrição.' };
  const inbound =
    goal === 'audio'
      ? incoming.find((m) => m.id === audioId)
      : incoming.find((m) => m.messageType === 'TEXT');
  if (goal !== 'audio' && goal !== 'rewrite' && incoming[0]?.messageType === 'AUDIO')
    return { error: 'A última resposta é de voz. Escolha Interpretar áudio.' };
  const question = goal === 'audio' ? transcript.trim() : inbound?.content.trim() || '';
  if (!question && goal !== 'rewrite' && goal !== 'follow')
    return { error: 'Aguarde uma mensagem de texto ou selecione um áudio recebido.' };
  if (goal === 'audio' && escalation(transcript) === 'OPTOUT')
    return { error: 'Pedido de descadastro. Não insista no contato.' };
  if ((question && escalation(question)) || (goal === 'rewrite' && escalation(draft)))
    return { error: 'Conversa sensível. Revise pessoalmente antes de responder.' };
  const past = chat.messages.filter((m) => m.messageType === 'TEXT' && m.id !== inbound?.id).slice(0, 12);
  const advice = guide(
    question,
    goal,
    draft,
    alternate,
    past
      .filter((m) => m.direction === 'INBOUND')
      .slice(0, 2)
      .map((m) => m.content)
      .join(' '),
  );
  if (useApi) {
    if (useApi === 'local' && !chat.local) return { error: 'IA local não configurada para esta conta.' };
    const context = past
      .reverse()
      .map((m) => (m.direction === 'INBOUND' ? 'Cliente' : 'Vendedor') + ' — ' + m.content);
    const coach = { goal, alternate, draft: goal === 'rewrite' ? draft : '' };
    const r =
      useApi === 'local'
        ? await localReply(projectId, question || draft || 'Retomar a conversa', context, coach)
        : await generate(
            projectId,
            question || draft || 'Retomar a conversa',
            'SUGGEST',
            undefined,
            conversationId,
            context,
            undefined,
            coach,
            provider,
            chat.actor,
          );
    if (!('text' in r)) return { error: r.error || 'Sem resposta disponível.' };
    if (!(await loadThread(projectId, conversationId, expected))) return { error: changed };
    return {
      advice: {
        message: r.text,
        privateTip: 'privateTip' in r ? String(r.privateTip) : advice.privateTip,
        task: 'task' in r ? String(r.task) : advice.task,
      },
      source: (useApi === 'local' ? 'IA local · ' : provider + ' · ') + r.source,
      leadId: chat.leadId,
    };
  }
  const ref = (await contextFor(projectId, question || draft))[0];
  return {
    advice,
    source: 'Guia local',
    reference: ref ? ref.source + ' — ' + ref.body.slice(0, 220) : undefined,
    leadId: chat.leadId,
  };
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
