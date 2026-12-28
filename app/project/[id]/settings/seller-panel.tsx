'use client';
import type { Provider } from '@/lib/seller-providers';

import { useState, useEffect, useRef } from 'react';
import {
  BookOpen,
  FileText,
  Globe,
  Table2,
  Plus,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  X,
  Upload,
  Settings2,
  MessageSquareText,
} from 'lucide-react';
import {
  sellerState,
  saveSource,
  extractSource,
  readSource,
  simulateSeller,
  saveSellerConfig,
  setAutomatic,
  removeSellerKey,
} from '@/app/actions/seller';

type State = Awaited<ReturnType<typeof sellerState>>;
type Material = Parameters<typeof saveSource>[1];
type Channel = { id: string; name: string; status: string };
const kinds = ['Arquivo', 'Site', 'Preços', 'Texto'];
const icons = [FileText, Globe, Table2, BookOpen];
const empty: Material = { title: '', kind: 'Arquivo', url: '', body: '', active: false };
const statuses: Record<string, string> = {
  TEST: 'Teste aprovado',
  SUGGEST: 'Sugestão',
  ACCEPTED: 'Envio aceito',
  READ: 'Lida',
  DELIVERED: 'Entregue',
  REVIEW: 'Revisão humana',
  FAILED: 'Falha',
  UNKNOWN: 'Verificar envio',
  PROCESSING: 'Em análise',
  READY: 'Gerada',
};

export function SellerPanel({
  projectId,
  channels,
  ready,
}: {
  projectId: string;
  channels: Channel[];
  ready: boolean;
}) {
  const [state, setState] = useState<State>();
  const [provider, choose] = useState<Provider>('Groq');
  const [tab, select] = useState('Integração');
  const [error, notify] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, edit] = useState<Material>(empty);
  const [question, ask] = useState('');
  const [result, show] = useState<{ text: string; source: string; api: boolean }>();
  const modal = useRef<HTMLDialogElement>(null);
  const key = useRef<HTMLInputElement>(null);
  const [limit, setLimit] = useState(20),
    [channel, setChannel] = useState('');
  useEffect(() => {
    let current = true;
    sellerState(projectId)
      .then((s) => {
        if (current) {
          setState(s);
          choose(s.provider ?? 'Groq');
          setLimit(s.policy?.dailyLimit || 10);
          setChannel(s.policy?.channelId || '');
        }
      })
      .catch(() => notify('Não foi possível carregar a base.'));
    return () => {
      current = false;
    };
  }, [projectId]);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    notify('');
    try {
      await action();
    } catch {
      notify('Não foi possível concluir. Atualize e confira o estado antes de repetir.');
    } finally {
      setBusy(false);
    }
  }
  const reload = async () => setState(await sellerState(projectId));
  if (!state) return <p role="status">{error || 'Carregando a base…'}</p>;
  const policy = state.policy;
  const active = state.sources.filter((s) => s.active).length;
  const enabled = !!policy?.enabled;
  const connected = ready && channels.some((c) => c.id === policy?.channelId && c.status === 'CONNECTED');
  const canEnable = !!(active && connected && policy?.tested && state.configured);
  const unsaved = channel !== (policy?.channelId || '') || limit !== (policy?.dailyLimit || 10);
  function open(data: Material) {
    notify('');
    edit(data);
    modal.current?.showModal();
  }
  function extract(file?: File) {
    const data = new FormData();
    if (file) data.append('file', file);
    else data.append('url', draft.url);
    if (draft.body && !confirm('Substituir o texto em edição pelo material importado?')) return;
    run(async () => {
      const r = await extractSource(projectId, data);
      if (!r.body) return notify(r.error || 'Arquivo ilegível.');
      edit({ ...draft, title: draft.title || r.name || '', body: r.body, active: false });
    });
  }
  const button = (label: string) => (
    <button
      type="button"
      key={label}
      disabled={busy}
      aria-pressed={tab === label}
      onClick={() => {
        select(label);
        notify('');
      }}
    >
      {label === 'Base de conhecimento' ? (
        <>
          Base<span className="seller-wide"> de conhecimento</span>
        </>
      ) : (
        label
      )}
    </button>
  );
  return (
    <div className="seller">
      <div className="bar spread">
        <h2>
          <Sparkles size={21} />
          Meu Vendedor
        </h2>
        <span className={enabled ? 'seller-status on' : 'seller-status'}>
          {enabled ? (connected ? 'Automação ativa' : 'Aguardando conexão') : 'Automação desligada'}
        </span>
      </div>
      <p className="bar sub">
        <ShieldCheck size={16} />
        Base exclusiva de <strong>{state.name}</strong>
      </p>
      <div className="bar seller-tabs">
        {['Integração', 'Base de conhecimento', 'Testar', 'Automação'].map(button)}
      </div>
      {error && (
        <p className="warn" role="status">
          {error}
        </p>
      )}
      {tab === 'Base de conhecimento' && (
        <>
          <div className="bar spread">
            <div>
              <strong>Materiais do negócio</strong>
              <p className="sub">
                {active} de {state.sources.length} fontes ativas
              </p>
            </div>
            <button className="primary" disabled={busy} onClick={() => open(empty)}>
              <Plus size={16} />
              Adicionar fonte
            </button>
          </div>
          {!state.sources.length ? (
            <section className="seller-empty">
              <BookOpen size={28} />
              <strong>Comece pelas dúvidas mais frequentes</strong>
              <p>Inclua os produtos, preços e condições que sua equipe pode compartilhar com clientes.</p>
              <div className="bar">
                {kinds.map((kind, i) => {
                  const Icon = icons[i];
                  return (
                    <button key={kind} disabled={busy} onClick={() => open({ ...empty, kind })}>
                      <Icon size={15} />
                      {kind}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : (
            <div className="seller-list">
              {state.sources.map((s) => {
                const Icon = icons[kinds.indexOf(s.kind)] || FileText;
                return (
                  <button
                    disabled={busy}
                    key={s.id}
                    onClick={() =>
                      run(async () => {
                        const doc = await readSource(projectId, s.id);
                        open({ ...doc, url: doc.url || '', previous: doc.updatedAt.toISOString() });
                      })
                    }
                  >
                    <span className="seller-icon">
                      <Icon size={19} />
                    </span>
                    <span>
                      <strong>{s.title}</strong>
                      <small>
                        {s.kind} · {new Date(s.updatedAt).toLocaleDateString('pt-BR')}
                      </small>
                    </span>
                    <span className={s.active ? 'lime' : 'sub'}>{s.active ? 'Ativa' : 'Inativa'}</span>
                    <ArrowRight size={15} />
                  </button>
                );
              })}
            </div>
          )}
          <p className="sub">
            Somente fontes ativas entram nas respostas. Selecione um material para atualizar ou desativar.
            Alterações pausam a automação até um novo teste.
          </p>
          <section>
            <div className="bar">
              <MessageSquareText size={18} />
              <strong>Uso pessoal na Inbox</strong>
            </div>
            <p>
              O guia de vendas usa regras e funciona sem chave. Em Minha IA, cada vendedor usa ChatGPT, Claude
              ou Muse em outra aba e escolhe o que copiar. A automação usa a API do projeto.
            </p>
          </section>
        </>
      )}
      {tab === 'Testar' && (
        <>
          <label>
            Simule uma pergunta de cliente
            <textarea
              rows={3}
              maxLength={900}
              value={question}
              placeholder="Quanto custa a mentoria individual?"
              onChange={(e) => {
                ask(e.target.value);
                show(undefined);
              }}
              disabled={busy}
            />
          </label>
          <p className="sub">
            A busca local é gratuita. O teste usa a IA configurada e conta no limite. Nenhuma mensagem é
            enviada ao WhatsApp.
          </p>
          <div className="bar">
            {[false, true].map((api) => (
              <button
                key={String(api)}
                className={api ? 'primary' : ''}
                disabled={busy || !active || !question.trim() || (api && !state.configured)}
                onClick={() =>
                  run(async () => {
                    show(undefined);
                    const r = await simulateSeller(projectId, question, api, state.provider);
                    if ('text' in r) show({ text: r.text, source: r.source, api });
                    else notify(r.error || 'Sem resposta.');
                    await reload();
                  })
                }
              >
                {api ? <Sparkles size={16} /> : <BookOpen size={16} />}
                {api ? 'Testar com ' + (state.provider ?? 'IA') : 'Buscar na base'}
              </button>
            ))}
          </div>
          {!active && <p className="warn">Ative uma fonte primeiro.</p>}
          {!state.configured && <p>Para testar a geração, escolha um provedor na aba Integração.</p>}
          {result && (
            <section className="seller-result">
              <b>{result.api ? 'Resposta simulada' : 'Trecho encontrado'}</b>
              <p>{result.text}</p>
              <small>Fonte · {result.source}</small>
            </section>
          )}
        </>
      )}
      {tab === 'Integração' && (
        <section>
          <div className="bar spread">
            <strong>{state.provider ? 'Configurado · ' + state.provider : 'Conectar uma IA'}</strong>
            <span className="sub">{state.used} chamadas hoje</span>
          </div>
          <p className="sub">
            Escolha uma IA para toda a equipe deste projeto. Na conversa, abra Meu Vendedor, clique em Gerar e
            revise o rascunho. Salvar a configuração não envia mensagens.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const payload = new FormData(e.currentTarget);
              run(async () => {
                const value = key.current?.value.trim() || '';

                payload.set('provider', provider);
                payload.set('credential', value);
                const msg = await saveSellerConfig(projectId, payload, limit, channel);
                if (msg) return notify(msg);
                if (key.current) key.current.value = '';
                await reload();
                show(undefined);
                notify(
                  'Configuração salva. Abra uma conversa e clique em Meu Vendedor. Automação desligada.',
                );
              });
            }}
          >
            <label>
              Provedor de texto
              <select
                disabled={busy}
                value={provider}
                onChange={(e) => {
                  choose(e.target.value as Provider);
                  notify('');
                  if (e.target.value === 'Groq') setLimit(Math.min(10, limit));
                }}
              >
                <option value="Groq">Groq · Cota gratuita da No Front</option>
                <option value="Claude">Claude · Chave de API da Anthropic</option>
                <option value="OpenAI">OpenAI (ChatGPT) · Chave de API da OpenAI</option>
              </select>
            </label>
            <p className="sub">
              Ao pedir uma sugestão, {provider} recebe a pergunta, até 12 mensagens, trechos da base e, se
              houver, o rascunho ou a transcrição. Você revisa antes de enviar.
            </p>
            {provider === 'Groq' ? (
              <>
                <strong>
                  {state.groqReady ? 'Até 10 chamadas diárias por projeto' : 'Aguardando a chave da No Front'}
                </strong>
                <p className="sub">
                  Somente texto. A cota compartilhada pode acabar antes do seu limite. Sem troca automática
                  para um serviço pago.
                </p>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    style={{ width: 18, height: 18, flexShrink: 0 }}
                    type="checkbox"
                    name="consent"
                    value="yes"
                    required
                    disabled={!state.groqReady}
                  />
                  Autorizo o envio desses textos à Groq para gerar sugestões e testes neste projeto.
                </label>
              </>
            ) : (
              <label>
                Chave de API (token) · {provider === 'OpenAI' ? 'GPT-4.1 mini' : 'Claude Haiku 5.5'}
                <input
                  key={provider}
                  ref={key}
                  type="password"
                  autoComplete="off"
                  required={state.provider !== provider}
                  placeholder={
                    state.provider === provider
                      ? 'Chave salva · preencha apenas para trocar'
                      : provider === 'Claude'
                        ? 'sk-ant-…'
                        : 'sk-…'
                  }
                />
                <span className="sub">
                  A assinatura do {provider === 'Claude' ? 'Claude' : 'ChatGPT'} não conecta sua conta ao CRM.
                  Use uma chave de API com saldo ou faturamento ativo. O provedor cobra o uso separadamente.{' '}
                  <a
                    target="_blank"
                    rel="noopener noreferrer"
                    href={
                      provider === 'Claude'
                        ? 'https://platform.claude.com/settings/keys'
                        : 'https://platform.openai.com/api-keys'
                    }
                  >
                    Obter chave de {provider} ↗
                  </a>
                </span>
              </label>
            )}
            {state.provider && provider !== state.provider && (
              <p>Salvar substitui a integração com {state.provider} e remove a credencial anterior.</p>
            )}
            <div className="seller-fields">
              {provider !== 'Groq' && (
                <label>
                  Número para automação
                  <select value={channel} onChange={(e) => setChannel(e.target.value)}>
                    <option value="">Escolher depois</option>
                    {channels
                      .filter((c) => c.status !== 'ARCHIVED')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.status === 'CONNECTED' ? '' : ' · Desconectado'}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                Limite diário
                <input
                  required
                  type="number"
                  min={1}
                  max={provider === 'Groq' ? 10 : 500}
                  value={limit || ''}
                  onChange={(e) => setLimit(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="bar">
              <p className="sub">Testes e tentativas contam no limite. Renovação à meia-noite UTC.</p>
              <button
                className="primary"
                disabled={busy || (provider === 'Groq' && !state.groqReady)}
                type="submit"
              >
                {enabled ? 'Salvar e pausar' : 'Salvar configuração'}
              </button>
              {state.configured && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Pausar a automação e desconectar a IA deste projeto?'))
                      run(async () => {
                        await removeSellerKey(projectId);
                        await reload();
                        show(undefined);
                      });
                  }}
                >
                  Desconectar {state.provider}
                </button>
              )}
            </div>
          </form>
          <section>
            <strong>Muse · Aguardando aprovação da Meta</strong>
            <p className="sub">
              A integração direta ainda não está disponível. Em Minha IA, você pode abrir o serviço em outra
              aba e copiar o texto manualmente.
            </p>
          </section>
        </section>
      )}
      {tab === 'Automação' && (
        <>
          <section>
            <div className="bar spread">
              <strong className="bar">
                <Settings2 size={17} />
                Respostas automáticas
              </strong>
              <span className="sub">
                {state.used} / {policy?.dailyLimit || 10} chamadas hoje
              </span>
            </div>
            {enabled && (
              <button
                disabled={busy}
                className="primary"
                onClick={() =>
                  run(async () => {
                    notify(await setAutomatic(projectId, false, policy!.version));
                    await reload();
                  })
                }
              >
                Pausar automação
              </button>
            )}
            <p>
              O Meu Vendedor responde a novas mensagens de texto mesmo com a equipe offline. Ao assumir a
              conversa no CRM, você pausa a automação para esse contato.
            </p>
            {state.provider === 'Groq' && (
              <p>
                A Groq só gera sugestões para revisão. Para automatizar, configure uma chave própria na aba
                Integração.
              </p>
            )}
          </section>
          {!enabled && state.provider !== 'Groq' && (
            <section>
              <strong>Antes de ativar</strong>
              <p>
                {[
                  !active && 'Ative uma fonte',
                  !state.configured && 'Configure a IA',
                  !connected && 'Conecte o número',
                  !policy?.tested && 'Teste com a IA',
                  unsaved && 'Salve as alterações',
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Tudo pronto para ativar.'}
              </p>
              <button
                className="primary"
                disabled={busy || !canEnable || unsaved}
                onClick={() => {
                  if (key.current?.value) return notify('Salve ou limpe a nova chave primeiro.');
                  if (
                    confirm('Autorizar respostas automáticas reais neste canal, com consumo da API da conta?')
                  )
                    run(async () => {
                      notify(await setAutomatic(projectId, true, policy!.version));
                      await reload();
                    });
                }}
              >
                Ativar respostas automáticas
              </button>
            </section>
          )}
          {state.logs.length > 0 && (
            <section>
              <strong>Atividade recente</strong>
              {state.logs.map((l) => (
                <div key={l.id} className="bar spread">
                  <small>{new Date(l.createdAt).toLocaleString('pt-BR')}</small>
                  <span>
                    {statuses[l.status] || 'Verificar'}
                    {l.source ? ' · ' + l.source : ''}
                  </span>
                </div>
              ))}
            </section>
          )}
        </>
      )}
      <dialog
        className="seller-dialog"
        ref={modal}
        aria-label="Material do negócio"
        onClose={() => {
          edit(empty);
          notify('');
        }}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              if (enabled && !confirm('Alterar a base pausa os envios automáticos. Continuar?')) return;
              const msg = await saveSource(projectId, draft);
              if (msg) return notify(msg);
              await reload();
              show(undefined);
              modal.current?.close();
            });
          }}
        >
          <div className="bar spread">
            <strong>{draft.id ? 'Editar fonte' : 'Adicionar fonte'}</strong>
            <button type="button" disabled={busy} aria-label="Fechar" onClick={() => modal.current?.close()}>
              <X size={16} />
            </button>
          </div>
          <div className="bar seller-tabs">
            {kinds.map((kind) => (
              <button
                type="button"
                key={kind}
                disabled={busy}
                aria-pressed={draft.kind === kind}
                onClick={() => edit({ ...draft, kind, active: false })}
              >
                {kind}
              </button>
            ))}
          </div>
          {['Arquivo', 'Preços'].includes(draft.kind) && (
            <div className="seller-upload">
              <Upload size={18} />
              <label>
                Importar arquivo
                <input
                  type="file"
                  disabled={busy}
                  accept=".pdf,.docx,.txt,.md,.csv,.xlsx"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) {
                      if (f.size <= 5242880) extract(f);
                      else notify('Use um arquivo de até 5 MB.');
                    }
                  }}
                />
              </label>
              <small>PDF com texto, DOCX, MD, TXT, CSV ou XLSX · até 5 MB</small>
            </div>
          )}
          {draft.kind === 'Site' && (
            <>
              <label>
                Endereço da página
                <input
                  required
                  type="url"
                  placeholder="https://exemplo.com/produtos"
                  value={draft.url}
                  onChange={(e) => edit({ ...draft, url: e.target.value, active: false })}
                />
              </label>
              <button disabled={busy || !draft.url} type="button" onClick={() => extract()}>
                Importar página pública
              </button>
              <small>
                Importação pontual por HTTPS, sem links internos ou atualização automática. Você também pode
                colar o texto.
              </small>
            </>
          )}
          <label>
            Título
            <input
              required
              maxLength={110}
              disabled={busy}
              value={draft.title}
              placeholder="Ex. Mentorias e condições de pagamento"
              onChange={(e) => edit({ ...draft, title: e.target.value })}
            />
          </label>
          <label>
            Conteúdo para o atendimento
            <textarea
              rows={7}
              maxLength={80000}
              disabled={busy}
              minLength={5}
              required
              value={draft.body}
              placeholder={
                draft.kind === 'Preços'
                  ? 'Produto, preço, condições e validade'
                  : 'Cole ou revise o texto do negócio…'
              }
              onChange={(e) => edit({ ...draft, body: e.target.value, active: false })}
            />
          </label>
          <small>
            Salvamos o texto revisado, sem o arquivo original. Confira valores, colunas e informações
            privadas. {draft.body.length.toLocaleString('pt-BR')} / 80.000
          </small>
          <label className="seller-check">
            <input
              type="checkbox"
              disabled={busy}
              checked={draft.active}
              onChange={(e) => edit({ ...draft, active: e.target.checked })}
            />
            Aprovo este conteúdo para respostas a clientes
          </label>
          {error && (
            <p className="warn" role="status">
              {error}
            </p>
          )}
          <button disabled={busy} className="primary">
            {busy ? 'Processando…' : draft.active ? 'Salvar e ativar fonte' : 'Salvar como inativa'}
          </button>
        </form>
      </dialog>
    </div>
  );
}
