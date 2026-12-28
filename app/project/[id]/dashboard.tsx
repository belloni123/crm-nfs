'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  ArrowRight,
  CircleDollarSign,
  ChartNoAxesColumn,
  TrendingUp,
  Users,
  Trophy,
  Clock3,
  ChevronDown,
  ListChecks,
  CircleX,
} from 'lucide-react';
import { allFilters, brl, deadline, matchesLead, overview, type SummaryLead } from '@/lib/commercial';
import { stageOutcome } from '@/lib/opportunity';
import { CommercialControls } from './commercial-controls';

type Props = {
  projectId: string;
  now: number;
  leads: SummaryLead[];
  pipelines: { id: string; name: string; stages: { id: string; name: string; color: string }[] }[];
  tasks: {
    id: string;
    title: string;
    dueDate: Date | null;
    leadId: string | null;
    lead: { name: string } | null;
  }[];
};

const colors = ['#a3e776', '#77b3fc', '#ba9ef8', '#ffc37d', '#63d4c7', '#ee8eac'];
const percent = (n: number, total: number) =>
  (total ? n / total : 0).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const rank = (entries: Map<string, number>) => [...entries].sort((a, b) => b[1] - a[1]);

function Origins({ data, total }: { data: Map<string, number>; total: number }) {
  const ranked = rank(data);
  const items =
    ranked.length > 6
      ? [
          ...ranked.slice(0, 5),
          ['Demais origens', ranked.slice(5).reduce((n, item) => n + item[1], 0)] as [string, number],
        ]
      : ranked;

  const gradient = items.map(([, amount], i) => {
    const start = (100 * items.slice(0, i).reduce((sum, item) => sum + item[1], 0)) / total;
    const end = start + (100 * amount) / total;
    return colors[i] + ' ' + start + '% ' + end + '%';
  });
  return (
    <section className="nf-panel">
      <h2>Origem dos leads ativos</h2>
      {total === 0 ? (
        <p className="nf-empty">Sem leads ativos neste recorte.</p>
      ) : (
        <div className="nf-origins">
          <div className="nf-ring" style={{ background: 'conic-gradient(' + gradient.join(',') + ')' }}>
            <div>
              <strong>{total}</strong>
              <span>{total === 1 ? 'lead' : 'leads'}</span>
            </div>
          </div>
          <ul>
            {items.map(([source, count], i) => (
              <li key={source + i}>
                <i style={{ backgroundColor: colors[i] }} />
                <span>{source}</span>
                <b>{count}</b>
                <small>{percent(count, total)}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function Dashboard({ projectId, now, leads, pipelines, tasks }: Props) {
  const [filters, change] = useState(allFilters);
  const [index, select] = useState(0);
  const pipeline = pipelines[index] || pipelines[0];
  const active = Object.values(filters).some(Boolean);
  const group = leads.filter((lead) => matchesLead(lead, filters, now));
  const ids = new Set(group.map((l) => l.id));
  const work = active ? tasks.filter((t) => t.leadId && ids.has(t.leadId)) : tasks;
  const late = work.filter((t) => deadline(t.dueDate, now).late).length;
  const stats = overview(group);
  const root = '/project/' + projectId;
  const stages =
    pipeline?.stages
      .filter((s) => stageOutcome(s.name) === 'OPEN')
      .map((s) => ({
        ...s,
        ...(stats.stages.get(s.id) || { count: 0, value: 0 }),
      })) || [];
  const max = Math.max(1, ...stages.map((s) => s.count));
  const metrics = [
    {
      label: 'Leads ativos',
      icon: Users,
      total: stats.active,
      note: stats.open === 1 ? '1 oportunidade aberta' : stats.open + ' oportunidades abertas',
    },
    { label: 'Em negociação', icon: CircleDollarSign, total: brl(stats.value), note: 'Valor em aberto' },
    {
      label: 'Vendas fechadas',
      icon: Trophy,
      total: brl(stats.sales),
      note: stats.won === 1 ? '1 venda ganha' : stats.won + ' vendas ganhas',
    },
    {
      label: 'Conversão',
      icon: TrendingUp,
      total: percent(stats.converted, group.length),
      note: stats.converted + ' de ' + group.length + ' leads com venda',
    },
  ];
  const params = new URLSearchParams();
  if (pipeline) params.set('pipeline', pipeline.id);
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return (
    <div className="nf-page nf-dashboard">
      <header className="nf-head">
        <div>
          <h1>Dashboard</h1>
          <p>Visão comercial do projeto</p>
        </div>
        <div className="nf-controls">
          <CommercialControls items={leads} filters={filters} change={change} />
        </div>
      </header>
      {active && (
        <p className="nf-note">
          Indicadores e tarefas dos leads selecionados. O período considera a entrada do lead no projeto.
        </p>
      )}
      <div className="nf-metrics" aria-live="polite">
        {metrics.map(({ label, total, note, icon: Icon }) => (
          <div key={label}>
            <span>
              <Icon size={17} />
              {label}
            </span>
            <strong>{total}</strong>
            <small>{note}</small>
          </div>
        ))}
      </div>
      <div className="nf-grid">
        <section className="nf-panel nf-stage-chart">
          <div className="nf-row">
            <h2>Negociações por etapa</h2>
            {pipelines.length > 1 ? (
              <label className="nf-select">
                <span>{pipeline.name}</span>
                <ChevronDown size={14} />
                <select
                  aria-label="Funil do gráfico"
                  value={index}
                  onChange={(e) => select(Number(e.target.value))}
                >
                  {pipelines.map((p, i) => (
                    <option key={p.id} value={i}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <small>{pipeline?.name}</small>
            )}
          </div>
          <div className="nf-bars">
            {stages.map((s) => (
              <div key={s.id}>
                <span>{s.name}</span>
                <div className="nf-track">
                  <i style={{ width: (100 * s.count) / max + '%', backgroundColor: s.color }} />
                </div>
                <b>{s.count}</b>
                <strong>{brl(s.value)}</strong>
              </div>
            ))}
            {!stages.length && <p className="nf-empty">Nenhuma etapa aberta neste funil.</p>}
          </div>
          <Link href={root + '/kanban?' + params} className="nf-link">
            Abrir Kanban <ArrowRight size={15} />
          </Link>
        </section>
        <Origins data={stats.origins} total={stats.active} />
        <section className="nf-panel">
          <div className="nf-row">
            <h2>
              <ListChecks size={18} /> Tarefas pendentes <small>{work.length}</small>
            </h2>
            <Link className="nf-link" href={root + '/tasks'}>
              Ver todas <ArrowUpRight size={14} />
            </Link>
          </div>
          {late > 0 && (
            <p className="nf-warning">{late === 1 ? '1 tarefa atrasada' : late + ' tarefas atrasadas'}</p>
          )}
          {work.length === 0 && <p className="nf-empty">Nenhuma tarefa pendente.</p>}
          <ul className="nf-tasks">
            {work.slice(0, 5).map((task) => {
              const due = deadline(task.dueDate, now);
              return (
                <li key={task.id}>
                  <div>
                    <strong>{task.title}</strong>
                    <small>{task.lead?.name || 'Tarefa do projeto'}</small>
                  </div>
                  <span className={due.late ? 'nf-warning' : ''}>
                    <Clock3 size={14} />
                    {due.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="nf-panel">
          <div className="nf-row">
            <h2>
              <CircleX size={18} /> Motivos de perda
            </h2>
            <small>{stats.lost === 1 ? '1 perda' : stats.lost + ' perdas'}</small>
          </div>
          {!stats.lost && <p className="nf-empty">Nenhuma perda registrada neste recorte.</p>}
          {rank(stats.losses).map(([reason, count]) => (
            <div key={reason} className="nf-reason">
              <div className="nf-row">
                <span>{reason}</span>
                <span>
                  {count} · {percent(count, stats.lost)}
                </span>
              </div>
              <div className="nf-track">
                <i style={{ width: (100 * count) / stats.lost + '%' }} />
              </div>
            </div>
          ))}
          <Link className="nf-link" href={root + '/leads?status=LOST'}>
            Ver perdas do projeto <ArrowRight size={15} />
          </Link>
        </section>
      </div>
      <p className="nf-note">
        <ChartNoAxesColumn size={16} /> A conversão inclui vendas arquivadas. O valor vendido inclui apenas as
        vendas não arquivadas.
      </p>
    </div>
  );
}
