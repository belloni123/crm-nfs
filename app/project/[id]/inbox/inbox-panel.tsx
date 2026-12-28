'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Search,
  Send,
  Sparkles,
  Paperclip,
  LockKeyhole,
  Check,
  CheckCheck,
  ImagePlus,
  ChevronLeft,
  PanelRight,
  Settings,
  CornerDownLeft,
  ListChecks,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  getWhatsAppConversations,
  getWhatsAppInstances,
  getWhatsAppMessages,
  sendWhatsAppMessage,
  associateLeadToConversation,
} from '@/app/actions/whatsapp';
import { createLead } from '@/app/actions/crm';
import { suggest, confirmAction } from '@/app/actions/wolf';
import { pauseSeller } from '@/app/actions/seller';
import { WhatsAppIcon } from '@/components/whatsapp-icon';
import { TalkMedia, VoiceRecorder, attachment, type Attachment } from './media';
import { PersonalAI } from './personal-ai';
import { opportunityStatus, stageOutcome } from '@/lib/opportunity';
type Chat = Awaited<ReturnType<typeof getWhatsAppConversations>>[number];
type Msg = Awaited<ReturnType<typeof getWhatsAppMessages>>[number];
type Props = {
  projectId: string;
  initial: Chat[];
  channels: Awaited<ReturnType<typeof getWhatsAppInstances>>;
  leads: { id: string; name: string; phone: string | null }[];
  stages: { name: string; id: string; pipeline: { name: string } }[];
  ready: boolean;
  admin: boolean;
  apiReady: boolean;
  autoChannel: string | null;
};
const display = (c: Chat) =>
  c.lead?.name ||
  (!/^\+?[\d@. ]+(lid)?$/.test(c.name)
    ? c.name
    : c.remoteJid?.endsWith('@s.whatsapp.net')
      ? '+' + c.whatsappId
      : 'Contato sem identificação');
const initials = (s: string) =>
  s
    .split(' ')
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
    .toUpperCase();
const time = (date: Date) =>
  new Date(date).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const states: Record<string, string> = {
  SENDING: 'Aguardando confirmação',
  SENT: 'Registro anterior',
  ACCEPTED: 'Aceita pela Evolution',
  DELIVERED: 'Entregue',
  READ: 'Lida',
  UNKNOWN: 'Sem confirmação',
  FAILED: 'Falhou',
  ECHO_LINKED: 'Aceita pela Evolution',
};
type Draft = { text: string; file?: Attachment; nonce?: string; uncertain?: boolean };
export function InboxPanel(props: Props) {
  const { initial, projectId, channels, admin, ready } = props;
  const [rows, setRows] = useState(initial),
    [query, setQuery] = useState(''),
    [channel, setChannel] = useState('');
  const param = useSearchParams().get('selected');
  const [id, select] = useState(param || '');
  const [drafts, save] = useState<Record<string, Draft>>({});
  const [error, setError] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const list = await getWhatsAppConversations(projectId);
      if (n === seq.current) {
        setRows(list);
        setError(false);
      }
    } catch {
      setError(true);
    }
  }, [projectId]);
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 12000);
    return () => clearInterval(t);
  }, [load]);
  const chat = rows.find((c) => c.id === id);
  const filtered = rows.filter(
    (c) =>
      (!channel || channel === c.instanceId) &&
      [display(c), c.lead?.phone, c.messages[0]?.content, c.instance.name, c.whatsappId]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  return (
    <div className={'wa inbox' + (chat ? ' chatting' : '')}>
      <aside className="queue">
        <div className="tools">
          <div className="bar spread">
            <h1>
              <WhatsAppIcon size={26} />
              WhatsApp
            </h1>
            {admin && (
              <Link
                aria-label="Configurar WhatsApp e Meu Vendedor"
                href={'/project/' + projectId + '/settings?tab=whatsapp'}
              >
                <Settings size={18} />
              </Link>
            )}
          </div>
          {admin && (
            <Link className="lime" href={'/project/' + projectId + '/settings?tab=whatsapp&section=seller'}>
              <Sparkles size={16} />
              Meu Vendedor
            </Link>
          )}
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Buscar conversas"
              placeholder="Buscar conversa"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select aria-label="Filtrar número" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">Todos os canais</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {!ready && <div className="warn">Envios pausados · Evolution sem configuração</div>}
          <div className="bar spread">
            <span className="cap">Conversas</span>
            <small>{filtered.length}</small>
          </div>
          {error && <button onClick={load}>Falha ao atualizar · Tentar de novo</button>}
        </div>
        <div className="people">
          {!filtered.length && <p>Nenhuma conversa encontrada.</p>}
          {filtered.map((c) => (
            <button key={c.id} className="contact" aria-pressed={c.id === id} onClick={() => select(c.id)}>
              <span className="avatar">{initials(display(c))}</span>
              <span className="person">
                <span className="bar spread">
                  <b>{display(c)}</b>
                  <small suppressHydrationWarning>{time(c.lastMessageAt)}</small>
                </span>
                <span className="excerpt">
                  {drafts[c.id]?.text
                    ? 'Rascunho · ' + drafts[c.id].text
                    : c.messages[0]?.messageType === 'AUDIO'
                      ? '🎙 Áudio'
                      : c.messages[0]?.messageType === 'IMAGE'
                        ? 'Imagem'
                        : c.messages[0]?.content || 'Sem mensagens'}
                </span>
                <small>
                  {c.sellerOptOut
                    ? 'Descadastro · '
                    : props.autoChannel === c.instanceId && c.sellerPaused
                      ? 'Atendimento humano · '
                      : ''}
                  {c.instance.name}
                  {c.instance.status === 'ARCHIVED' ? ' · Arquivado' : ''}
                </small>
              </span>
            </button>
          ))}
        </div>
      </aside>
      {chat ? (
        <Thread
          key={chat.id}
          {...props}
          chat={chat}
          load={load}
          back={() => select('')}
          draft={drafts[id] || { text: '' }}
          save={(d) => save((prev) => ({ ...prev, [id]: d }))}
        />
      ) : (
        <div className="empty">
          <WhatsAppIcon size={32} />
          <h2>{rows.length ? 'Selecione uma conversa' : 'Conecte seu primeiro número'}</h2>
          <p>Abra o atendimento para consultar o lead e pedir uma sugestão ao Meu Vendedor.</p>
          {admin && <Link href={'/project/' + projectId + '/settings?tab=whatsapp'}>Gerenciar conexões</Link>}
        </div>
      )}
    </div>
  );
}
function Thread({
  projectId,
  chat,
  load,
  back,
  draft,
  save,
  ready,
  apiReady,
  autoChannel,
  stages,
  leads,
}: Props & {
  chat: Chat;
  load: () => Promise<void>;
  back: () => void;
  draft: Draft;
  save: (d: Draft) => void;
}) {
  const [messages, setMessages] = useState<Msg[]>([]),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [panel, setPanel] = useState(false),
    [action, setAction] = useState<'task' | 'note' | null>(null);
  const [proposal, setProposal] = useState<{
    advice: { message: string; privateTip: string; task: string };
    source: string;
    latest: string;
    leadId: string | null;
  } | null>(null);
  const last = chat.messages[0]?.id || '',
    id = chat.id,
    lead = chat.lead;
  const current = proposal?.latest === last && proposal.leadId === chat.leadId ? proposal : null;
  const [search, setSearch] = useState(''),
    [result, setResult] = useState('');
  const drawer = useRef<HTMLDialogElement>(null),
    end = useRef<HTMLDivElement>(null),
    nonce = useRef(''),
    input = useRef<HTMLTextAreaElement>(null);
  const stale = proposal && !current;
  const canSend =
    ready && chat.instance.status === 'CONNECTED' && !!chat.remoteJid?.endsWith('@s.whatsapp.net');
  const status = chat.messages[0]?.status,
    lastDisplayed = messages.at(-1)?.id;
  const historySize = useRef(0),
    version = useRef(0);
  const refresh = useCallback(async () => {
    const revision = ++version.current;
    const msgs = await getWhatsAppMessages(projectId, id);
    if (revision !== version.current) return;
    if (!historySize.current) setMore(msgs.length === 40);
    setMessages((prev) => {
      const pos = prev.findIndex((m) => m.id === msgs[0]?.id);
      if (pos > 0) return [...prev.slice(0, pos), ...msgs];
      return msgs;
    });
  }, [projectId, id]);
  useEffect(() => {
    refresh().catch(() => setError('Falha ao buscar mensagens.'));
  }, [refresh, last, status]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [lastDisplayed]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch {
      setError('Operação sem confirmação. Verifique o histórico antes de repetir.');
    } finally {
      setBusy(false);
    }
  }
  function ask(alternate = false, useApi = false) {
    run(async () => {
      const r = await suggest(projectId, id, alternate, last, useApi);
      if (!r.advice) {
        setError(r.error || 'Sugestão indisponível.');
        return;
      }
      setProposal({ advice: r.advice, latest: last, source: r.source, leadId: r.leadId });
      setResult('');
    });
  }
  function insert() {
    if (!current || (draft.text && !confirm('Substituir o texto deste rascunho?'))) return;
    save({ ...draft, text: current.advice.message, nonce: undefined });
    input.current?.focus();
  }
  const image = draft.file?.data.startsWith('data:image/');
  function attach(file?: File) {
    if (!file) return;
    if (!file.size || file.size > 5242880) return setError('O arquivo deve ter conteúdo e até 5 MB.');
    run(async () => {
      try {
        save({ ...draft, file: await attachment(file, file.name), nonce: undefined });
      } catch {
        setError('Não foi possível abrir o anexo.');
      }
    });
  }
  function send() {
    if (!canSend || busy || (!draft.text.trim() && !draft.file)) return;
    if (image && draft.text.length > 1024) return setError('Reduza a legenda para até 1.024 caracteres.');
    if (
      draft.uncertain &&
      !confirm(
        'O envio anterior não foi confirmado. Confira o WhatsApp para evitar duplicidade. Iniciar um novo envio?',
      )
    )
      return;
    const key = draft.nonce || crypto.randomUUID();
    save({ ...draft, nonce: key });
    run(async () => {
      const status = await sendWhatsAppMessage(
        projectId,
        id,
        draft.file?.name || draft.text,
        key,
        draft.file?.data,
        draft.file?.voice,
        image ? draft.text : '',
      );
      if (['ACCEPTED', 'READ', 'DELIVERED', 'ECHO_LINKED'].includes(status)) {
        save({ text: draft.file && !image ? draft.text : '' });
        setProposal(null);
      } else {
        const uncertain = ['UNKNOWN', 'SENDING'].includes(status);
        save({ ...draft, uncertain, nonce: undefined });
        setError(
          uncertain
            ? 'Sem confirmação. Confira no aparelho antes de enviar de novo.'
            : 'Envio recusado. Rascunho preservado. Revise o canal e o conteúdo.',
        );
      }
      await Promise.all([load(), refresh()]);
    });
  }
  function openReview(kind: 'task' | 'note') {
    nonce.current = crypto.randomUUID();
    setAction(kind);
    drawer.current?.showModal();
  }
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(10, 0, 0, 0);
  return (
    <>
      <section className="thread">
        <div className="head bar spread">
          <div className="bar">
            <button className="mobile" onClick={back} aria-label="Voltar às conversas">
              <ChevronLeft size={18} />
            </button>
            <span className="avatar">{initials(display(chat))}</span>
            <div>
              <h2>{display(chat)}</h2>
              <small>
                {chat.instance.name} ·{' '}
                {canSend
                  ? 'Conectado'
                  : chat.instance.status === 'ARCHIVED'
                    ? 'Arquivado'
                    : chat.instance.status === 'CONNECTED' && ready
                      ? 'Identidade pendente'
                      : 'Envio pausado'}
              </small>
            </div>
          </div>
          {chat.sellerOptOut ? (
            <span className="warn">Automação bloqueada · descadastro</span>
          ) : (
            autoChannel === chat.instanceId && (
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if (
                      chat.sellerPaused &&
                      !confirm('Retomar respostas automáticas para as próximas mensagens?')
                    )
                      return;
                    if (!(await pauseSeller(projectId, id, !chat.sellerPaused)))
                      setError('Não foi possível mudar o atendimento.');
                    await load();
                  })
                }
              >
                {chat.sellerPaused ? 'Retomar automação' : 'Assumir conversa'}
              </button>
            )
          )}
          <button className="showlead" onClick={() => setPanel(true)} aria-label="Abrir ficha">
            <PanelRight size={17} />
            Ficha
          </button>
        </div>
        <div className="history" role="log" aria-label="Histórico">
          {more && (
            <button
              onClick={() =>
                run(async () => {
                  const prev = await getWhatsAppMessages(projectId, id, messages[0].id);
                  historySize.current++;
                  setMore(prev.length === 40);
                  setMessages((existing) => [...prev, ...existing]);
                })
              }
            >
              Carregar anteriores
            </button>
          )}
          {messages.map((m, i) => {
            const mine = m.direction === 'OUTBOUND',
              date = new Date(m.createdAt).toLocaleDateString('pt-BR');
            const src = m.mediaUrl || '';
            const media = ['AUDIO', 'IMAGE'].includes(m.messageType);
            const receipt = mine
              ? !m.confirmed && ['SENT', 'READ', 'DELIVERED'].includes(m.status)
                ? 'Registro anterior'
                : states[m.status] || 'Sem confirmação'
              : '';
            const today = new Date(),
              yesterday = new Date();
            yesterday.setDate(today.getDate() - 1);
            return (
              <div key={m.id}>
                {(!i || new Date(messages[i - 1].createdAt).toLocaleDateString('pt-BR') !== date) && (
                  <div className="day">
                    {date === today.toLocaleDateString('pt-BR')
                      ? 'Hoje'
                      : date === yesterday.toLocaleDateString('pt-BR')
                        ? 'Ontem'
                        : date}
                  </div>
                )}
                <div className={'bubble' + (mine ? ' mine' : '')}>
                  {src && media && <TalkMedia src={src} image={m.messageType === 'IMAGE'} />}
                  {!media && /^(https:\/\/|data:application\/pdf;)/.test(src) && (
                    <a href={src} target="_blank" rel="noreferrer" download>
                      Ver anexo
                    </a>
                  )}
                  {mine && m.id.startsWith('seller-') && <small>Meu Vendedor · Automático</small>}
                  {(!media || (!/^\[(IMAGE|AUDIO)\]$/i.test(m.content) && m.messageType !== 'AUDIO')) && (
                    <p>{m.content}</p>
                  )}
                  <small className="stamp" title={receipt}>
                    {time(m.createdAt)}{' '}
                    {mine &&
                      (receipt === 'Lida' || receipt === 'Entregue' ? (
                        <CheckCheck
                          size={16}
                          color={receipt === 'Lida' ? 'var(--ticks)' : undefined}
                          aria-label={receipt}
                        />
                      ) : receipt === 'Aceita pela Evolution' ? (
                        <Check size={15} aria-label={receipt} />
                      ) : (
                        <span>{receipt}</span>
                      ))}
                  </small>
                </div>
              </div>
            );
          })}
          <div ref={end} />
        </div>
        <div className="editor">
          {current && (
            <div className="wolf">
              <div className="bar spread">
                <strong className="bar lime">
                  <Sparkles size={17} /> Meu Vendedor <small>{current.source}</small>
                </strong>
                <button onClick={() => setProposal(null)} aria-label="Fechar sugestão">
                  <X size={15} />
                </button>
              </div>
              <p className="sub">
                <LockKeyhole size={13} /> {current.advice.privateTip}
              </p>
              {current.advice.message && (
                <>
                  <blockquote>{current.advice.message}</blockquote>
                  <div className="bar">
                    <button className="primary" disabled={busy} onClick={insert}>
                      <CornerDownLeft size={15} />
                      Inserir no rascunho
                    </button>
                    <button disabled={busy} onClick={() => ask(true)}>
                      <RefreshCw size={14} />
                      Outra opção
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          {stale && <p className="warn">Conversa alterada. Peça uma nova sugestão.</p>}
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <div className="compose">
            {draft.file && (
              <div className="bar spread preview">
                {image || draft.file.data.startsWith('data:audio/') ? (
                  <TalkMedia key={draft.file.data.slice(-50)} src={draft.file.data} image={image} />
                ) : (
                  draft.file.name
                )}
                <button disabled={busy} onClick={() => save({ ...draft, file: undefined, nonce: undefined })}>
                  <X size={15} />
                  Remover
                </button>
              </div>
            )}
            <div className="writer">
              <label title="Anexar áudio, imagem ou PDF" className="attach">
                <Paperclip size={21} />
                <input
                  aria-label="Anexar arquivo"
                  type="file"
                  disabled={busy || !!draft.file}
                  accept="image/png,image/jpeg,image/webp,audio/mpeg,audio/ogg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/webm,application/pdf"
                  onChange={(e) => {
                    attach(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              <label title="Enviar imagem" className="attach">
                <ImagePlus size={21} />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Enviar imagem"
                  disabled={busy || !!draft.file}
                  onChange={(e) => {
                    attach(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              <textarea
                disabled={busy || (!!draft.file && !image)}
                ref={input}
                aria-label="Mensagem para o cliente"
                maxLength={image ? 1024 : 4096}
                rows={1}
                value={draft.text}
                onChange={(e) => save({ ...draft, text: e.target.value, nonce: undefined })}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    !window.matchMedia('(pointer: coarse)').matches
                  ) {
                    e.preventDefault();
                    if (!e.repeat) send();
                  }
                }}
                placeholder={
                  image ? 'Adicionar legenda…' : draft.file ? 'Anexo separado' : 'Digite uma mensagem'
                }
              />
              {!draft.file && (
                <VoiceRecorder
                  ready={!busy && canSend}
                  fail={setError}
                  finish={(file) => save({ ...draft, file, nonce: undefined })}
                />
              )}
              {(draft.file || draft.text.trim()) && (
                <button
                  className="round"
                  aria-label="Enviar"
                  title="Enviar"
                  disabled={!canSend || busy}
                  onClick={send}
                >
                  <Send size={19} />
                </button>
              )}
            </div>
            <div className="bar ai-tools">
              <button className="lime" disabled={busy} onClick={() => ask()}>
                <Sparkles size={16} />
                {busy ? 'Aguarde…' : 'Meu Vendedor'}
              </button>
              {apiReady && (
                <button
                  disabled={busy || chat.sellerOptOut}
                  title="Usa uma chamada da API do projeto"
                  onClick={() => ask(false, true)}
                >
                  Gerar com OpenAI
                </button>
              )}
              <PersonalAI
                disabled={busy || !!draft.file}
                draft={draft.text}
                incoming={
                  messages
                    .slice(-10)
                    .reverse()
                    .find((m) => m.direction === 'INBOUND' && m.messageType === 'TEXT')?.content
                }
                revision={last}
                insert={(text) => {
                  save({ ...draft, text, nonce: undefined });
                  input.current?.focus();
                }}
              />
            </div>
          </div>
          {!canSend && (
            <small>
              {ready && chat.instance.status === 'CONNECTED'
                ? 'Número sem confirmação. Aguarde uma mensagem com telefone verificado ou inicie pelo lead.'
                : 'Envios pausados. Você pode preparar um rascunho.'}
            </small>
          )}
        </div>
      </section>
      <aside className={'record' + (panel ? ' showing' : '')}>
        <div className="bar spread">
          <h2>Ficha do lead</h2>
          <button className="showlead" aria-label="Fechar ficha" onClick={() => setPanel(false)}>
            <X size={16} />
          </button>
        </div>
        {lead ? (
          <>
            <h3>{lead.name}</h3>
            <p className="sub">
              {lead.company} {lead.phone}
            </p>
            {lead.pipelineEntries.map((e, i) => (
              <div key={i}>
                <small>{e.pipeline.name}</small>
                <p className="stage">
                  {e.stage.name}{' '}
                  {opportunityStatus(e.status, e.stage.name) === 'WON'
                    ? '· Ganho'
                    : opportunityStatus(e.status, e.stage.name) === 'LOST'
                      ? '· Perdido'
                      : ''}
                </p>
              </div>
            ))}
            <small>Origem</small>
            <p>{lead.origin?.name || 'Não informada'}</p>
            <small>Responsável</small>
            <p>{lead.assignedUser?.name || 'Não atribuído'}</p>
            <div className="next">
              <strong className="bar">
                <ListChecks size={18} />
                Próxima ação
              </strong>
              {current ? (
                <>
                  <p>{current.advice.task}</p>
                  <button disabled={busy} onClick={() => openReview('task')}>
                    Revisar tarefa
                  </button>
                  <button disabled={busy} onClick={() => openReview('note')}>
                    Registrar nota
                  </button>
                </>
              ) : (
                <p>Peça uma sugestão ao Meu Vendedor para preparar o próximo passo.</p>
              )}
              {result && (
                <p role="status" className="lime">
                  {result}
                </p>
              )}
            </div>
            <button
              onClick={() => {
                if (confirm('Desvincular este lead mantendo o histórico?'))
                  run(async () => {
                    await associateLeadToConversation(projectId, id, null);
                    await load();
                  });
              }}
            >
              Desvincular lead
            </button>
          </>
        ) : (
          <>
            <p>Escolha o contato correto para liberar tarefas e notas.</p>
            <input
              placeholder="Buscar lead"
              aria-label="Buscar lead"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search &&
              leads
                .filter((l) => (l.name + ' ' + (l.phone || '')).toLowerCase().includes(search.toLowerCase()))
                .slice(0, 6)
                .map((l) => (
                  <button
                    key={l.id}
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await associateLeadToConversation(projectId, id, l.id);
                        await load();
                      })
                    }
                  >
                    {l.name} · {l.phone}
                  </button>
                ))}
            <details>
              <summary>Criar lead</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  run(async () => {
                    const newLead = await createLead(projectId, {
                      stageId: String(data.get('stage')),
                      name: String(data.get('name')),
                      phone: chat.remoteJid?.endsWith('@s.whatsapp.net') ? chat.whatsappId : undefined,
                      preserveExistingOpportunity: true,
                    });
                    await associateLeadToConversation(projectId, id, newLead.id);
                    await load();
                  });
                }}
              >
                <label>
                  Nome
                  <input required name="name" />
                </label>
                <label>
                  Etapa
                  <select required name="stage">
                    {stages
                      .filter((s) => stageOutcome(s.name) === 'OPEN')
                      .map((s) => (
                        <option value={s.id} key={s.id}>
                          {s.pipeline.name} · {s.name}
                        </option>
                      ))}
                  </select>
                </label>
                <button disabled={busy}>Criar e vincular</button>
              </form>
            </details>
          </>
        )}
        <details>
          <summary>Contexto do Meu Vendedor</summary>
          <p>
            O guia local orienta por tema e mostra trechos das fontes ativas. Gerar com OpenAI usa a API do
            projeto quando configurada. A opção Minha IA abre o serviço em outra aba. Só compartilhe o que
            puder colar na sua conta pessoal.
          </p>
        </details>
      </aside>
      <dialog ref={drawer} onClose={() => setAction(null)}>
        {action && current && lead ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              run(async () => {
                const r = await confirmAction(
                  projectId,
                  id,
                  lead.id,
                  last,
                  action,
                  String(data.get('text')),
                  action === 'task' ? new Date(String(data.get('due'))).toISOString() : '',
                  nonce.current,
                );
                if (r === 'OK') {
                  setError('');
                  setResult(action === 'task' ? 'Tarefa criada.' : 'Nota interna registrada.');
                  drawer.current?.close();
                } else setError(r);
              });
            }}
          >
            <h2>{action === 'task' ? 'Criar tarefa' : 'Salvar nota interna'}</h2>
            <p>{lead.name} · Sem envio ao cliente</p>
            <textarea
              required
              maxLength={500}
              rows={4}
              name="text"
              aria-label="Descrição"
              defaultValue={action === 'task' ? current.advice.task : current.advice.privateTip}
            />
            {action === 'task' && (
              <label>
                Retorno para você · Horário local
                <input
                  type="datetime-local"
                  name="due"
                  required
                  defaultValue={new Date(+tomorrow - tomorrow.getTimezoneOffset() * 60000)
                    .toISOString()
                    .slice(0, 16)}
                />
              </label>
            )}
            <p role="alert">{error}</p>
            <div className="bar spread">
              <button type="button" disabled={busy} onClick={() => drawer.current?.close()}>
                Cancelar
              </button>
              <button className="primary" disabled={busy}>
                Confirmar
              </button>
            </div>
          </form>
        ) : (
          <button onClick={() => drawer.current?.close()}>Conversa alterada · Voltar</button>
        )}
      </dialog>
    </>
  );
}
