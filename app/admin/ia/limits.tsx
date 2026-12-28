'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, RefreshCw, ShieldCheck } from 'lucide-react';
import { changeLimit, getLimits } from '@/app/actions/ai-limits';
type Summary = Awaited<ReturnType<typeof getLimits>>;
export function Limits({ initial }: { initial: Summary }) {
  const [data, setData] = useState(initial),
    [query, search] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, report] = useState('');
  const [drafts, edit] = useState<Record<string, string>>({});
  const projects = data.projects.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  async function apply(row?: Summary['projects'][number]) {
    if (busy) return;
    setBusy(true);
    report('');
    try {
      let stale = false;
      if (row) {
        const next = Number(drafts[row.id]);
        if (next === 0 && !confirm('Pausar o uso da equipe e desligar a automação de ' + row.name + '?'))
          return;
        stale = !(await changeLimit(row.id, next, row.limit));
      }
      const fresh = await getLimits();
      setData(fresh);
      if (row)
        edit((prev) => {
          const copy = { ...prev };
          delete copy[row.id];
          return copy;
        });
      else edit({});
      report(
        stale
          ? 'A cota mudou em outra sessão. Confira o valor atualizado.'
          : row
            ? 'Cota salva para ' + row.name + '.'
            : 'Consumo atualizado.',
      );
    } catch {
      report('Não foi possível confirmar. Atualize para conferir a cota.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-[#0b0d0e] text-white p-4 md:p-10">
      <div className="mx-auto max-w-5xl">
        <Link href="/admin" className="inline-flex items-center gap-2 text-sm text-accent">
          <ArrowLeft size={16} />
          Superadmin
        </Link>
        <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-bold">Limites de IA</h1>
          <button
            disabled={busy}
            className="flex gap-2 items-center text-sm rounded-lg border border-white/15 px-3 py-2"
            onClick={() => {
              if (!Object.keys(drafts).length || confirm('Descartar edições e atualizar?')) void apply();
            }}
          >
            <RefreshCw size={15} />
            Atualizar
          </button>
        </div>
        <div className="my-6 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-accent/25 bg-accent/5 p-5">
            <strong className="flex items-center gap-2 text-accent">
              <ShieldCheck size={19} />
              Seu acesso pessoal · Groq
            </strong>
            <p className="text-sm mt-2 text-zinc-300">
              Sem limite interno. Suas chamadas não descontam da equipe. A autorização do projeto e os limites
              da Groq continuam valendo.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-5">
            <strong>Groq · {data.shared} chamadas hoje</strong>
            <p className="text-sm mt-2 text-zinc-300">
              Inclui seu uso. As equipes podem usar até 90 chamadas no total por dia, sujeitas à
              disponibilidade da Groq.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap justify-between items-center gap-3">
          <h2 className="text-lg font-bold">Projetos ({projects.length})</h2>
          <input
            aria-label="Buscar projeto"
            placeholder="Buscar projeto"
            value={query}
            onChange={(e) => search(e.target.value)}
            className="w-full sm:w-64 border border-white/15 rounded-lg px-3 py-2 bg-black/30 text-sm"
          />
        </div>
        <p className="text-sm text-zinc-400 mt-3">
          Cada equipe divide uma cota diária entre os usuários. Testes e tentativas contam. O dia reinicia à
          meia-noite UTC. Novos projetos começam com 10 chamadas. Use zero para pausar. Alterar o limite não
          autoriza o envio de dados.
        </p>
        <div role="status" className="min-h-8 text-accent text-sm py-2">
          {msg}
        </div>
        <div className="border border-white/10 rounded-xl divide-y divide-white/10 overflow-hidden">
          {projects.map((p) => {
            const value = drafts[p.id] ?? String(p.limit);
            return (
              <form
                key={p.id}
                className="grid grid-cols-2 md:grid-cols-[2fr_1fr_1fr_auto] items-center gap-4 p-4 bg-white/[0.025]"
                onSubmit={(e) => {
                  e.preventDefault();
                  void apply(p);
                }}
              >
                <div className="min-w-0">
                  <h3 className="font-semibold break-words">{p.name}</h3>
                  <span className="text-xs text-zinc-400">{p.provider ?? 'Sem integração ativa'}</span>
                </div>
                <div className="text-sm">
                  <div className="text-xs text-zinc-400 mb-1">Uso da equipe</div>
                  {p.used} / {p.limit} {p.limit === 0 ? '· Pausado' : p.used >= p.limit ? '· Esgotado' : ''}
                  <div className="mt-2 rounded-full bg-white/10 h-1">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: (p.limit ? Math.min(100, (100 * p.used) / p.limit) : 0) + '%' }}
                    />
                  </div>
                </div>
                <label className="text-xs text-zinc-400">
                  Limite diário
                  <input
                    type="number"
                    min={0}
                    max={500}
                    required
                    disabled={busy}
                    aria-label={'Limite de ' + p.name}
                    value={value}
                    onChange={(e) => edit({ ...drafts, [p.id]: e.target.value })}
                    className="block mt-1 w-full px-3 py-2 text-sm text-white bg-black/40 border border-white/15 rounded-lg"
                  />
                </label>
                <button
                  disabled={busy || !value || Number(value) === p.limit}
                  className="self-end px-5 py-2 rounded-lg bg-accent font-semibold text-sm text-black disabled:bg-white/10 disabled:text-zinc-400"
                >
                  Salvar
                </button>
              </form>
            );
          })}
          {!projects.length && <p className="p-6 text-sm">Nenhum projeto encontrado.</p>}
        </div>
      </div>
    </main>
  );
}
