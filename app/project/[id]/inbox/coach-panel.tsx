'use client';
import type { Provider } from '@/lib/seller-providers';

import { useRef, useState } from 'react';
import {
  Sparkles,
  MessageCircle,
  ShieldQuestion,
  Handshake,
  PenLine,
  RotateCcw,
  ScanFace,
  AudioLines,
  LockKeyhole,
  CornerDownLeft,
  X,
  ChevronDown,
} from 'lucide-react';
import { actions, type Goal } from '@/lib/coach';
import { suggest, transcribeVoice, canUseDraft } from '@/app/actions/wolf';
import type { Advice } from '@/lib/wolf';
import { TalkMedia } from './media';
import './coach.css';
const icons = {
  reply: MessageCircle,
  objection: ShieldQuestion,
  close: Handshake,
  rewrite: PenLine,
  follow: RotateCcw,
  profile: ScanFace,
  audio: AudioLines,
};
type Result = { advice: Advice; source: string; reference?: string; latest: string; leadId: string | null };
type Props = {
  project: string;
  id: string;
  last: string;
  leadId: string | null;
  name: string;
  api: Provider | undefined;
  localAI: boolean;
  localSpeech: boolean;
  admin: boolean;
  blocked: boolean;
  draft: string;
  onResult: (s: Result | null) => void;
  insert: (message: string) => boolean;
  history: {
    id: string;
    direction: string;
    messageType: string;
    content: string;
    mediaUrl: string | null;
    createdAt: Date;
  }[];
};
export function CoachPanel({
  project,
  id,
  last,
  leadId,
  name,
  api,
  localAI,
  localSpeech,
  admin,
  blocked,
  draft,
  onResult,
  insert,
  history,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [goal, choose] = useState<Goal>('reply'),
    [result, set] = useState<Result | null>(null),
    [problem, warn] = useState(''),
    [busy, wait] = useState(''),
    [revision, update] = useState(last);
  const [variant, toggle] = useState(false),
    [cloud, setCloud] = useState<boolean | 'local'>(false),
    [text, edit] = useState(''),
    [voice, select] = useState(''),
    [openLead, setLead] = useState(leadId);
  const recent = history
    .slice(-18)
    .reverse()
    .filter((m) => m.direction === 'INBOUND');
  const clips = recent.filter((m) => m.messageType === 'AUDIO');
  const selected = clips.find((m) => m.id === voice);
  const stale = revision !== last || openLead !== leadId;
  function clear() {
    set(null);
    warn('');
    onResult(null);
  }
  async function request(mode: Goal, alt = false, remote: boolean | 'local' = false) {
    if (busy || blocked) return;
    clear();
    choose(mode);
    toggle(alt);
    setCloud(remote);
    if (mode === 'audio' && !text.trim()) return;
    if (mode === 'rewrite' && !text.trim()) return;
    wait(
      remote === 'local'
        ? 'Preparando com IA local…'
        : remote
          ? 'Consultando ' + api + '…'
          : 'Lendo a conversa…',
    );
    try {
      const r = await suggest(
        project,
        id,
        alt,
        last,
        remote,
        mode,
        mode === 'rewrite' ? text : '',
        mode === 'audio' ? text : '',
        voice,
        api,
      );
      if (!r.advice) {
        if (
          remote &&
          r.error &&
          /IA local|cota |limite de chamadas|limite do provedor|retida para revisão|não confirmou a resposta/i.test(
            r.error,
          )
        ) {
          const fallback = await suggest(
            project,
            id,
            alt,
            last,
            false,
            mode,
            mode === 'rewrite' ? text : '',
            mode === 'audio' ? text : '',
            voice,
          );
          if (fallback.advice) {
            const item = {
              advice: fallback.advice,
              source: fallback.source,
              reference: fallback.reference,
              latest: last,
              leadId: fallback.leadId,
            };
            setCloud(false);
            set(item);
            onResult(item);
          }
        }
        return warn(r.error || 'Sugestão indisponível.');
      }
      const item = {
        advice: r.advice,
        source: r.source,
        reference: r.reference,
        latest: last,
        leadId: r.leadId,
      };
      set(item);
      onResult(item);
    } catch {
      warn('Falha ao gerar sugestão. Confira a conexão.');
    } finally {
      wait('');
    }
  }
  function change(mode: Goal) {
    clear();
    choose(mode);
    edit(mode === 'rewrite' ? draft : '');
    select(clips[0]?.id || '');
    toggle(false);
    setCloud(false);
    if (mode !== 'rewrite' && mode !== 'audio') void request(mode);
  }
  function start() {
    update(last);
    setLead(leadId);
    change(draft.trim() ? 'rewrite' : recent[0]?.messageType === 'AUDIO' ? 'audio' : 'reply');
    if (!dialog.current?.open) dialog.current?.showModal();
  }
  async function apply() {
    if (!result || busy || stale || blocked) return;
    wait('Conferindo a conversa…');
    try {
      if (!(await canUseDraft(project, id, result.latest, result.leadId))) {
        clear();
        warn('Chegou uma atualização. Confira a conversa e peça outra sugestão.');
        return;
      }
      if (dialog.current?.open && insert(result.advice.message)) dialog.current.close();
    } catch {
      warn('Não foi possível conferir a conversa. Tente novamente.');
    } finally {
      wait('');
    }
  }
  async function transcribe() {
    if (!selected || busy) return;
    if (
      !localSpeech &&
      !confirm('Enviar este áudio à OpenAI para transcrição? Será usada uma chamada paga do projeto.')
    )
      return;
    if (text && !confirm('Substituir o trecho digitado pela transcrição?')) return;
    clear();
    wait('Transcrevendo o áudio…');
    try {
      const r = await transcribeVoice(project, id, last, voice, !localSpeech);
      if ('text' in r) edit(r.text);
      else warn(r.error || 'Confira o áudio.');
    } catch {
      warn('Não consegui transcrever. Digite a parte importante.');
    } finally {
      wait('');
    }
  }
  const input = goal === 'audio' || goal === 'rewrite';
  return (
    <>
      <button className="lime" disabled={blocked || !!busy} onClick={start}>
        <Sparkles size={16} />
        Meu Vendedor
        <ChevronDown size={14} />
      </button>
      <dialog ref={dialog} aria-labelledby="coach-title" className="coach">
        <header>
          <div>
            <h2 id="coach-title">
              <Sparkles size={19} /> Meu Vendedor
            </h2>
            <p>{name} · Você revisa antes de enviar</p>
          </div>
          <button aria-label="Fechar Meu Vendedor" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </header>
        {stale || blocked ? (
          <div className="coach-main">
            <p role="alert">A conversa mudou ou foi pausada. Confira o histórico.</p>
            {!blocked && (
              <button disabled={!!busy} onClick={start}>
                Atualizar sugestão
              </button>
            )}
          </div>
        ) : (
          <div className="coach-body">
            <nav aria-label="Objetivo da conversa">
              {(Object.keys(actions) as Goal[]).map((k) => {
                const Icon = icons[k];
                return (
                  <button key={k} aria-pressed={goal === k} disabled={!!busy} onClick={() => change(k)}>
                    <Icon size={17} />
                    {actions[k]}
                  </button>
                );
              })}
            </nav>
            <section className="coach-main" aria-busy={!!busy}>
              <div className="bar spread">
                <strong>{actions[goal]}</strong>
                <small>{result?.source || 'Revisão manual'}</small>
              </div>
              {goal === 'audio' && (
                <>
                  {selected ? (
                    <>
                      <select
                        aria-label="Áudio recebido"
                        disabled={!!busy}
                        value={voice}
                        onChange={(e) => {
                          select(e.target.value);
                          edit('');
                          clear();
                        }}
                      >
                        {clips.map((m, i) => (
                          <option value={m.id} key={m.id}>
                            Áudio {clips.length - i} · {new Date(m.createdAt).toLocaleString('pt-BR')}
                          </option>
                        ))}
                      </select>
                      {selected.mediaUrl && <TalkMedia key={voice} src={selected.mediaUrl} />}
                      {localSpeech || api === 'OpenAI' ? (
                        <button disabled={!!busy} onClick={transcribe}>
                          <AudioLines size={16} />
                          {localSpeech ? 'Transcrever localmente' : 'Transcrever com OpenAI'}
                        </button>
                      ) : (
                        <p>
                          A transcrição por API exige OpenAI. Você também pode digitar o trecho que ouviu.
                        </p>
                      )}
                      <p>
                        Revise a transcrição antes de sugerir uma resposta.{' '}
                        {localSpeech ? 'Limite local de 2 minutos.' : ''}
                      </p>
                    </>
                  ) : (
                    <p>Nenhum áudio recebido entre as 18 mensagens recentes.</p>
                  )}
                </>
              )}
              {input && (goal === 'rewrite' || selected) ? (
                <>
                  <label>
                    {goal === 'audio' ? 'Trecho do áudio' : 'Seu rascunho'}
                    <textarea
                      maxLength={1400}
                      rows={3}
                      value={text}
                      disabled={!!busy}
                      placeholder={
                        goal === 'audio' ? 'Transcreva ou digite o trecho…' : 'Escreva como você responderia…'
                      }
                      onChange={(e) => {
                        edit(e.target.value);
                        clear();
                      }}
                    />
                  </label>
                  {!result && (
                    <button disabled={!text.trim() || !!busy} onClick={() => request(goal)}>
                      {goal === 'audio' ? 'Sugerir resposta ao áudio' : 'Revisar texto'}
                    </button>
                  )}
                </>
              ) : (
                !input &&
                recent[0]?.messageType === 'TEXT' && (
                  <p className="coach-quote">{recent[0].content.slice(0, 220)}</p>
                )
              )}
              {busy && <p role="status">{busy}</p>}
              {problem && (
                <p role="alert" className="warn">
                  {problem}
                </p>
              )}
              {result && (
                <>
                  <div className="coach-insight">
                    <strong>
                      <LockKeyhole size={14} /> Só para você
                    </strong>
                    <p>{result.advice.privateTip}</p>
                    {result.reference && (
                      <details>
                        <summary>Consultar fonte</summary>
                        <p>{result.reference}</p>
                      </details>
                    )}
                    {goal === 'profile' && (
                      <p>
                        <b>Próxima ação</b> · {result.advice.task}
                      </p>
                    )}
                  </div>
                  {result.advice.message && (
                    <>
                      <div className="coach-copy">
                        <small>Resposta sugerida</small>
                        <blockquote>{result.advice.message}</blockquote>
                      </div>
                      <div className="bar">
                        <button className="primary" disabled={!!busy} onClick={apply}>
                          <CornerDownLeft size={16} />
                          Inserir no rascunho
                        </button>
                        <button disabled={!!busy} onClick={() => request(goal, !variant, cloud)}>
                          <RotateCcw size={14} />
                          {cloud === true ? 'Outra com ' + api : 'Outra opção'}
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
              <footer>
                {localAI && (
                  <button
                    disabled={!!busy || (input && !text.trim())}
                    onClick={() => request(goal, false, 'local')}
                  >
                    <Sparkles size={16} />
                    Gerar com IA local
                  </button>
                )}
                {api ? (
                  <>
                    <p>
                      Ao gerar, {api} recebe a pergunta, até 12 mensagens de contexto, trechos da base e, se
                      houver, o rascunho ou a transcrição.{' '}
                      {api === 'Groq' ? 'Cota compartilhada da No Front.' : 'Uso pago pela conta do projeto.'}
                    </p>
                    <button
                      disabled={!!busy || (input && !text.trim())}
                      onClick={() => request(goal, false, true)}
                    >
                      <Sparkles size={15} />
                      Gerar com {api}
                    </button>
                  </>
                ) : (
                  <p>
                    Guia de vendas sem custo.{' '}
                    {admin ? (
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        href={'/project/' + project + '/settings?tab=whatsapp&section=seller'}
                      >
                        Conectar Groq, Claude ou OpenAI
                      </a>
                    ) : (
                      'Peça ao administrador para configurar a IA.'
                    )}
                  </p>
                )}
              </footer>
            </section>
          </div>
        )}
      </dialog>
    </>
  );
}
