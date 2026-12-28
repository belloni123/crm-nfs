'use client';

import { useRef, useState } from 'react';
import { Copy, ExternalLink, X } from 'lucide-react';
import { personalPrompt, providers, receivedContext } from '@/lib/wolf';

type Provider = keyof typeof providers;
type Props = {
  disabled: boolean;
  draft: string;
  incoming?: string;
  revision: string;
  insert: (value: string) => void;
};
export function PersonalAI({ disabled, draft, incoming, revision, insert }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const [service, setService] = useState<Provider>('ChatGPT');
  const [request, setRequest] = useState('');
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState('');
  const [original, setOriginal] = useState('');
  const [included, setIncluded] = useState(false);
  const stale = original !== revision;

  function open() {
    setOriginal(revision);
    setRequest(personalPrompt(draft));
    setIncluded(false);
    setCopied('');
    setAnswer('');
    dialog.current?.showModal();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(request);
      setCopied('Texto copiado. Cole na aba da IA após conferir sua conta.');
    } catch {
      text.current?.select();
      setCopied('Selecione e copie o texto manualmente.');
    }
  }
  function apply() {
    if (!answer.trim() || stale || disabled) return;
    if (draft.trim() && !confirm('Substituir o rascunho atual pela resposta da IA?')) return;
    dialog.current?.close();
    insert(answer.trim());
  }
  return (
    <>
      <button type="button" disabled={disabled} onClick={open} aria-haspopup="dialog">
        Minha IA <ExternalLink size={14} />
      </button>
      <dialog
        className="personal-ai"
        ref={dialog}
        aria-labelledby="ai-personal-title"
        onClose={() => {
          setRequest('');
          setAnswer('');
        }}
      >
        <div className="bar spread">
          <h2 id="ai-personal-title">Minha IA</h2>
          <button type="button" aria-label="Fechar Minha IA" onClick={() => dialog.current?.close()}>
            <X size={16} />
          </button>
        </div>
        <p className="sub">
          Uso manual em outra aba. Copie o pedido e cole a resposta aqui. Só o que você colar no serviço será
          compartilhado.
        </p>
        <div className="bar" role="group" aria-label="Escolha sua IA">
          {(Object.keys(providers) as Provider[]).map((s) => (
            <button type="button" key={s} aria-pressed={s === service} onClick={() => setService(s)}>
              {s}
            </button>
          ))}
        </div>
        {service === 'Muse' ? (
          <p className="sub">
            A integração direta do Muse aguarda aprovação da Meta. Por enquanto, o acesso é manual.
          </p>
        ) : (
          <p className="sub">
            Para gerar sugestões dentro da conversa, peça ao administrador para conectar a API{' '}
            {service === 'Claude' ? 'da Anthropic' : 'da OpenAI'} em Meu Vendedor → Integração. A API é
            cobrada separadamente da assinatura.
          </p>
        )}
        {service === 'ChatGPT' && (
          <p className="sub">Você pode selecionar seu GPT de vendas na aba do ChatGPT.</p>
        )}
        <div className="bar spread">
          <label htmlFor="personal-request">Revise o pedido</label>
          {incoming && !included && (
            <button
              type="button"
              disabled={stale}
              onClick={() => {
                const context = receivedContext(incoming);
                setRequest((current) => context + '\n\n' + current);
                setIncluded(true);
                setCopied('');
              }}
            >
              Incluir última mensagem de texto
            </button>
          )}
        </div>
        <textarea
          ref={text}
          id="personal-request"
          rows={6}
          value={request}
          onChange={(e) => {
            setRequest(e.target.value);
            setCopied('');
          }}
        />
        <p className="sub">Remova nomes e dados privados antes de copiar.</p>
        {stale && (
          <p role="alert" className="warn">
            A conversa mudou. Feche e abra Minha IA para revisar o contexto atual.
          </p>
        )}
        <div className="bar">
          <button type="button" disabled={stale || !request.trim()} onClick={copy}>
            <Copy size={15} />
            Copiar pedido
          </button>
          <a target="_blank" rel="noopener noreferrer" href={providers[service]}>
            Abrir {service} <ExternalLink size={15} />
          </a>
        </div>
        <span role="status" className="lime">
          {copied}
        </span>
        <label htmlFor="personal-answer">Cole a resposta da IA</label>
        <textarea
          id="personal-answer"
          placeholder="Revise a resposta antes de usar…"
          maxLength={4096}
          rows={2}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
        />
        <button
          className="primary"
          type="button"
          disabled={disabled || stale || !answer.trim()}
          onClick={apply}
        >
          Inserir no rascunho
        </button>
      </dialog>
    </>
  );
}
