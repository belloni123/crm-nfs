'use client';
import { useEffect, useState } from 'react';
import { getWhatsAppInstances, manageChannel } from '@/app/actions/whatsapp';
import { SellerPanel } from './seller-panel';
import { MessageSquare, Sparkles } from 'lucide-react';
type Channels = Awaited<ReturnType<typeof getWhatsAppInstances>>;
export function ChannelSettings({
  projectId,
  initial,
  ready,
}: {
  projectId: string;
  initial: Channels;
  ready: boolean;
}) {
  const [channels, setChannels] = useState(initial),
    [qr, setQr] = useState<{ code: string; id: string } | null>(null),
    [info, setInfo] = useState(''),
    [busy, setBusy] = useState(false);
  const [seller, setSeller] = useState(false);
  useEffect(() => {
    setSeller(new URLSearchParams(location.search).get('section') === 'seller');
  }, [projectId]);
  const [name, setName] = useState('');
  useEffect(() => {
    if (!qr) return;
    let running = false,
      alive = true;
    const timeout = setTimeout(() => {
      setQr(null);
      setInfo('Solicite um novo código se o celular ainda não conectou.');
    }, 45000);
    const poll = setInterval(async () => {
      if (running) return;
      running = true;
      try {
        await manageChannel(projectId, qr.id, 'verify');
        const rows = await getWhatsAppInstances(projectId);
        if (alive && rows.some((c) => c.id === qr.id && c.status === 'CONNECTED')) {
          setChannels(rows);
          setQr(null);
          setInfo('Conexão confirmada.');
        }
      } catch {
        if (alive) setInfo('Verifique a conexão novamente.');
      } finally {
        running = false;
      }
    }, 4500);
    return () => {
      alive = false;
      clearTimeout(timeout);
      clearInterval(poll);
    };
  }, [qr, projectId]);
  async function run(action: Parameters<typeof manageChannel>[2], id = '') {
    if (
      action === 'archive' &&
      !confirm(
        'Pausar este canal no CRM? A sessão externa será mantida e o histórico continuará disponível. Novas mensagens recebidas pelo webhook continuarão no histórico.',
      )
    )
      return;
    setBusy(true);
    setQr(null);
    setInfo('');
    try {
      const result = await manageChannel(projectId, id, action, name);
      const rows = await getWhatsAppInstances(projectId);
      setChannels(rows);
      if (action === 'create') setName('');
      if (result.qr) setQr({ id: result.channelId, code: result.qr });
      setInfo(result.error || result.info || '');
    } catch {
      setInfo('A operação não foi confirmada. Atualize a página antes de repetir.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="wa settings-wa">
      <div className="bar seller-tabs">
        <button aria-pressed={!seller} onClick={() => setSeller(false)}>
          <MessageSquare size={16} />
          Números
        </button>
        <button aria-pressed={seller} onClick={() => setSeller(true)}>
          <Sparkles size={16} />
          Meu Vendedor
        </button>
      </div>
      {seller ? (
        <SellerPanel key={projectId} projectId={projectId} channels={channels} ready={ready} />
      ) : (
        <>
          <h2>
            <MessageSquare /> WhatsApp
          </h2>
          <p>Conecte cada número à Evolution API. O histórico permanece no CRM ao arquivar.</p>
          {!ready ? (
            <p className="warn">
              Configuração pendente. Confira a URL da Evolution, a chave, o segredo do webhook e a URL do CRM
              no servidor.
            </p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run('create');
              }}
              className="bar"
            >
              <input
                required
                maxLength={80}
                aria-label="Nome do canal"
                placeholder="Nome do canal"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button className="primary" disabled={busy}>
                Conectar número
              </button>
            </form>
          )}
          {channels.map((c) => (
            <section key={c.id}>
              <div className="bar spread">
                <strong>{c.name}</strong>
                <span className={ready && c.status === 'CONNECTED' ? 'lime' : 'sub'}>
                  {c.status === 'ARCHIVED'
                    ? 'Arquivado'
                    : !ready
                      ? 'Indisponível'
                      : c.status === 'CONNECTED'
                        ? 'Conectado'
                        : c.status === 'PROVISIONING'
                          ? 'Cadastro pendente'
                          : 'Desconectado'}
                </span>
              </div>
              <div className="bar">
                {c.status === 'ARCHIVED' ? (
                  <button disabled={busy} onClick={() => run('restore', c.id)}>
                    Restaurar canal
                  </button>
                ) : (
                  <>
                    <button disabled={busy || !ready} onClick={() => run('verify', c.id)}>
                      Verificar conexão
                    </button>
                    <button disabled={busy || !ready} onClick={() => run('pair', c.id)}>
                      {c.status === 'CONNECTED' ? 'Atualizar webhook' : 'Parear com QR'}
                    </button>
                    <button disabled={busy} onClick={() => run('archive', c.id)}>
                      Arquivar
                    </button>
                  </>
                )}
              </div>
              {qr?.id === c.id && (
                <>
                  <img alt="QR temporário da Evolution" width="212" height="212" src={qr.code} />
                  <p>
                    Abra o WhatsApp → Aparelhos conectados → Conectar aparelho. Verificando automaticamente…
                  </p>
                  <button onClick={() => setQr(null)}>Ocultar código</button>
                </>
              )}
            </section>
          ))}
          <div role="status">{info}</div>
          <button className="bar spread" onClick={() => setSeller(true)}>
            <Sparkles size={16} />
            Meu Vendedor · Base de conhecimento e automação
          </button>
        </>
      )}
    </div>
  );
}
