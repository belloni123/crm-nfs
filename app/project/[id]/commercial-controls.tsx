'use client';

import { CalendarDays, ChevronDown, UserRound, Radio, X } from 'lucide-react';
import { allFilters, type CommercialFilters } from '@/lib/commercial';

type FilterItem = {
  assignedUserId?: string | null;
  assignedUser?: { name: string | null; email: string } | null;
  originId?: string | null;
  origin?: { name: string } | null;
};
export function CommercialControls({
  items,
  filters,
  change,
}: {
  items: FilterItem[];
  filters: CommercialFilters;
  change: (value: CommercialFilters) => void;
}) {
  const owners = new Map<string, string>(),
    sources = new Map<string, string>();
  for (const lead of items) {
    owners.set(
      lead.assignedUserId || 'none',
      lead.assignedUser?.name || lead.assignedUser?.email || 'Sem responsável',
    );
    sources.set(lead.originId || 'none', lead.origin?.name || 'Sem origem');
  }
  // Um filtro vindo do painel pode não ter oportunidades abertas neste funil.
  if (filters.owner && !owners.has(filters.owner)) owners.set(filters.owner, 'Responsável sem oportunidades');
  if (filters.source && !sources.has(filters.source)) sources.set(filters.source, 'Origem sem oportunidades');
  const fields = [
    {
      key: 'period',
      title: 'Entrada dos leads',
      label: 'Todo o período',
      icon: CalendarDays,
      options: [
        ['7', 'Últimos 7 dias'],
        ['30', 'Últimos 30 dias'],
        ['90', 'Últimos 90 dias'],
      ],
    },
    {
      key: 'owner',
      title: 'Responsável',
      label: 'Responsável',
      icon: UserRound,
      options: [...owners].sort((a, b) => a[1].localeCompare(b[1])),
    },
    {
      key: 'source',
      title: 'Origem',
      label: 'Origem',
      icon: Radio,
      options: [...sources].sort((a, b) => a[1].localeCompare(b[1])),
    },
  ] as const;
  return (
    <>
      {fields.map(({ key, title, label, icon: Icon, options }) => (
        <label title={title} key={key} className={'nf-select ' + (filters[key] ? 'chosen' : '')}>
          <Icon size={15} />
          <span>{options.find(([v]) => v === filters[key])?.[1] || label}</span>
          <ChevronDown size={14} />
          <select
            aria-label={title}
            value={filters[key]}
            onChange={(e) => change({ ...filters, [key]: e.target.value })}
          >
            <option value="">
              {key === 'period'
                ? 'Entrada dos leads · Todo o período'
                : key === 'owner'
                  ? 'Todos os responsáveis'
                  : 'Todas as origens'}
            </option>
            {options.map(([value, name]) => (
              <option key={value} value={value}>
                {key === 'period' ? 'Entrada · ' : ''}
                {name}
              </option>
            ))}
          </select>
        </label>
      ))}
      {Object.values(filters).some(Boolean) && (
        <button
          className="nf-ghost"
          title="Limpar filtros"
          aria-label="Limpar filtros"
          onClick={() => change(allFilters)}
        >
          <X size={16} />
        </button>
      )}
    </>
  );
}
