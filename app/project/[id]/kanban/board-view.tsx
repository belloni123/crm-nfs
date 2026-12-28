'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowRightLeft,
  CalendarClock,
  ChevronDown,
  CircleX,
  Clock3,
  Columns3,
  ListFilter,
  Plus,
  Search,
  Trophy,
  X,
} from 'lucide-react';
import { allFilters, brl, deadline, matchesLead, type CommercialFilters } from '@/lib/commercial';
import { stageOutcome } from '@/lib/opportunity';
import { CommercialControls } from '../commercial-controls';
import type { Lead, Pipeline, Stage } from './kanban-board';

type Item = Lead & { stageId: string; value: number; updatedAt?: Date };
type Props = {
  projectId: string;
  pipelines: Pipeline[];
  current: Pipeline | null;
  items: Item[];
  initialFilters: CommercialFilters;
  change: (p: Pipeline) => void;
  add: (stage: string) => void;
  open: (lead: string) => void;
  move: (lead: string, stage: string) => void;
  now: number;
  busy: Set<string>;
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();
const searchText = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const dragType = 'application/x-nfs-lead';
function nextTask(item: Item) {
  return item.tasks.reduce<Lead['tasks'][number] | undefined>(
    (first, task) =>
      !first || (task.dueDate && (!first.dueDate || task.dueDate < first.dueDate)) ? task : first,
    undefined,
  );
}
function MoveDialog({
  item,
  stages,
  move,
  close,
}: {
  item: Item;
  stages: Stage[];
  move: Props['move'];
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="nf-dialog"
      aria-label="Mover oportunidade"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div>
        <div className="nf-row">
          <h2>Mover oportunidade</h2>
          <button className="nf-ghost" aria-label="Fechar" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <p>
          {item.name} · {brl(item.value)}
        </p>
        {stages.map((stage) => {
          const result = stageOutcome(stage.name);
          return (
            <button
              key={stage.id}
              disabled={stage.id === item.stageId}
              className={'nf-destination ' + result}
              onClick={() => {
                close();
                move(item.id, stage.id);
              }}
            >
              {result === 'WON' ? (
                <Trophy size={16} />
              ) : result === 'LOST' ? (
                <CircleX size={16} />
              ) : (
                <i style={{ background: stage.color }} />
              )}
              {result === 'WON' ? 'Fechar venda' : result === 'LOST' ? 'Registrar perda' : stage.name}
              {result !== 'OPEN' && <small>{stage.name}</small>}
              {stage.id === item.stageId ? <small>Atual</small> : <ArrowRight size={15} />}
            </button>
          );
        })}
      </div>
    </dialog>
  );
}

export function BoardView({
  items,
  pipelines,
  current,
  change,
  add,
  open,
  move,
  projectId,
  now,
  initialFilters,
  busy,
}: Props) {
  const [filters, filter] = useState(initialFilters);
  const [search, setSearch] = useState('');
  const [advanced, expand] = useState(false);
  const [overdue, setOverdue] = useState(false);
  const [over, highlight] = useState('');
  const [target, choose] = useState<Item | null>(null);
  const [dragging, drag] = useState('');
  const stages = current?.stages || [];
  const active = stages.filter((s) => stageOutcome(s.name) === 'OPEN');
  const finals = stages.filter((s) => stageOutcome(s.name) !== 'OPEN');
  const phrase = searchText(search.trim());
  const selected = Object.values(filters).filter(Boolean).length + Number(overdue);
  const visible = items.filter(
    (item) =>
      matchesLead(item, filters, now) &&
      (!phrase ||
        searchText(
          [item.name, item.company, item.email, item.phone, ...item.tags.map((t) => t.name)].join(' '),
        ).includes(phrase)) &&
      (!overdue || deadline(nextTask(item)?.dueDate ?? null, now).late),
  );
  const total = visible.reduce((sum, item) => sum + item.value, 0);
  const clear = () => {
    filter(allFilters);
    setSearch('');
    setOverdue(false);
  };
  const dropProps = (stage: Stage) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragging || !e.dataTransfer.types.includes(dragType)) return;
      e.preventDefault();
      highlight(stage.id);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) highlight('');
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData(dragType);
      highlight('');
      drag('');
      if (id && id === dragging) move(id, stage.id);
    },
  });
  return (
    <div className="nf-page nf-board">
      <header className="nf-head">
        <div>
          <div className="nf-title">
            <h1>Kanban</h1>
            {current && (
              <label className="nf-select">
                <Columns3 size={15} />
                <span>{current.name}</span>
                {pipelines.length > 1 && (
                  <>
                    <ChevronDown size={15} />
                    <select
                      aria-label="Funil"
                      value={current.id}
                      onChange={(e) => {
                        const next = pipelines.find((p) => p.id === e.target.value);
                        if (next) {
                          change(next);
                          clear();
                        }
                      }}
                    >
                      {pipelines.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </label>
            )}
          </div>
          <p aria-live="polite">
            {visible.length} {visible.length === 1 ? 'oportunidade' : 'oportunidades'} · <b>{brl(total)}</b>{' '}
            em aberto
          </p>
        </div>
        <button
          className="nf-primary"
          disabled={!active.length}
          onClick={() => add(active[0].id)}
          aria-label="Nova oportunidade"
        >
          <Plus size={17} />
          <span>Nova oportunidade</span>
        </button>
      </header>
      <div className="nf-toolbar">
        <label className="nf-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="Buscar no funil"
            placeholder="Buscar no funil"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button
          aria-expanded={advanced}
          className={'nf-refine nf-select ' + (selected ? 'chosen' : '')}
          onClick={() => expand(!advanced)}
        >
          <ListFilter size={16} />
          Filtros {selected || ''}
        </button>
        <div className={'nf-controls ' + (advanced ? 'expanded' : '')}>
          <CommercialControls items={items} filters={filters} change={filter} />
          <button aria-pressed={overdue} className="nf-overdue" onClick={() => setOverdue(!overdue)}>
            <Clock3 size={15} />
            Em atraso
          </button>
        </div>
      </div>
      {(selected > 0 || phrase) && (
        <div className="nf-filter-note">
          {filters.period ? 'Período pela entrada do lead. ' : ''}
          {visible.length} de {items.length} no funil <button onClick={clear}>Limpar tudo</button>
        </div>
      )}
      {!active.length ? (
        <p className="nf-empty">Este funil não tem etapas abertas. Confira as configurações do projeto.</p>
      ) : (
        <div className="nf-lanes" aria-label="Etapas em aberto" tabIndex={0}>
          {active.map((stage) => {
            const cards = visible.filter((l) => l.stageId === stage.id);
            return (
              <section
                key={stage.id}
                className={'nf-lane ' + (stage.id === over ? 'over' : '')}
                {...dropProps(stage)}
              >
                <div className="nf-row">
                  <h2>
                    <i style={{ backgroundColor: stage.color }} />
                    {stage.name}
                    <small>{cards.length}</small>
                  </h2>
                  <button
                    className="nf-ghost"
                    onClick={() => add(stage.id)}
                    aria-label={'Novo lead em ' + stage.name}
                  >
                    <Plus size={17} />
                  </button>
                </div>
                <div className="nf-subtotal">{brl(cards.reduce((sum, l) => sum + l.value, 0))}</div>
                <div className="nf-cards">
                  {cards.map((item) => {
                    const task = nextTask(item),
                      due = deadline(task?.dueDate ?? null, now);
                    const owner = item.assignedUser?.name || item.assignedUser?.email;
                    const days = item.updatedAt
                      ? Math.max(0, Math.floor((now - new Date(item.updatedAt).getTime()) / 86400000))
                      : 0;
                    return (
                      <article
                        key={item.id}
                        className={'nf-lead ' + (dragging === item.id ? 'dragging' : '')}
                        draggable={!busy.has(item.id)}
                        onDragStart={(e) => {
                          e.dataTransfer.setData(dragType, item.id);
                          drag(item.id);
                        }}
                        onDragEnd={() => {
                          drag('');
                          highlight('');
                        }}
                      >
                        <button
                          className="nf-open"
                          title={[
                            item.company,
                            item.origin?.name,
                            task?.title,
                            task?.dueDate?.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          onClick={() => open(item.id)}
                          aria-label={'Abrir ' + item.name}
                        >
                          <strong>{item.name}</strong>
                          <span>
                            {[item.company, item.origin?.name].filter(Boolean).join(' · ') || 'Sem empresa'}
                          </span>
                        </button>
                        <button
                          className="nf-move"
                          disabled={busy.has(item.id)}
                          onClick={() => choose(item)}
                          aria-label={'Mover ' + item.name}
                          title="Mover, fechar venda ou registrar perda"
                        >
                          <ArrowRightLeft size={16} />
                        </button>
                        <div className="nf-value">
                          <b>{brl(item.value)}</b>
                          <span className={item.priority} title="Prioridade">
                            {item.priority === 'ALTA'
                              ? 'Alta'
                              : item.priority === 'BAIXA'
                                ? 'Baixa'
                                : 'Média'}
                          </span>
                        </div>
                        {item.tags.length > 0 && (
                          <div className="nf-tags">
                            {item.tags.map((tag) => (
                              <span key={tag.id}>
                                <i style={{ background: tag.color }} />
                                {tag.name}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className={'nf-deadline ' + (due.late ? 'nf-warning' : '')} title={task?.title}>
                          <CalendarClock size={14} />
                          {item.tasks.length > 1 && <b title="Tarefas pendentes">{item.tasks.length}</b>}
                          {task ? (
                            <span>
                              {due.label} · {task.title}
                              {}
                            </span>
                          ) : (
                            'Sem tarefa pendente'
                          )}
                        </div>
                        <div className="nf-owner">
                          <b>{owner ? initials(owner) : '?'}</b>
                          <span title={owner || ''}>{owner || 'Sem responsável'}</span>
                          <small title="Última atualização da oportunidade">
                            <Clock3 size={12} />
                            {days ? days + 'd' : '< 1d'}
                          </small>
                        </div>
                      </article>
                    );
                  })}
                  {!cards.length && (
                    <p className="nf-empty">
                      {selected || phrase ? 'Sem resultados' : 'Nenhuma oportunidade'}
                    </p>
                  )}
                  <button className="nf-add" onClick={() => add(stage.id)}>
                    <Plus size={15} /> Adicionar lead
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      )}
      {finals.length > 0 && (
        <div className="nf-finals">
          {finals.map((stage) => {
            const won = stageOutcome(stage.name) === 'WON';
            return (
              <div
                key={stage.id}
                className={(won ? 'WON' : 'LOST') + (over === stage.id ? ' over' : '')}
                {...dropProps(stage)}
              >
                <Link
                  href={'/project/' + projectId + '/leads?status=' + (won ? 'WON' : 'LOST')}
                  title={won ? 'Ver vendas do projeto' : 'Ver perdas do projeto'}
                >
                  {won ? <Trophy size={17} /> : <CircleX size={17} />}
                  <strong>{stage.name}</strong>
                  <span>{dragging ? 'Solte aqui' : won ? 'Ver vendas' : 'Ver perdas'}</span>
                  <ArrowRight size={15} />
                </Link>
              </div>
            );
          })}
        </div>
      )}
      {target && <MoveDialog item={target} move={move} stages={stages} close={() => choose(null)} />}
    </div>
  );
}
