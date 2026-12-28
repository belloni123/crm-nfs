import { opportunityStatus, stageOutcome } from './opportunity';

const money = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
export const brl = (value: number) => money.format(value);
const date = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  timeZone: 'America/Sao_Paulo',
});
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
export function deadline(due: Date | string | null, now: number) {
  if (!due) return { label: 'Sem prazo', late: false };
  const time = new Date(due);
  const late = time.getTime() < now;
  const label =
    day.format(time) === day.format(now)
      ? 'Hoje'
      : day.format(time) === day.format(now + 86400000)
        ? 'Amanhã'
        : date.format(time).replace(' de ', ' ').replace('.', '');
  return { label: late ? 'Atrasada' : label, late };
}
export type CommercialFilters = { owner: string; source: string; period: string };
export const allFilters: CommercialFilters = { owner: '', source: '', period: '' };
export function matchesLead(
  lead: { assignedUserId?: string | null; originId?: string | null; createdAt: Date | string },
  filters: CommercialFilters,
  now: number,
) {
  return (
    (!filters.owner || (lead.assignedUserId || 'none') === filters.owner) &&
    (!filters.source || (lead.originId || 'none') === filters.source) &&
    (!filters.period ||
      day.format(new Date(lead.createdAt)) >= day.format(now - (Number(filters.period) - 1) * 86400000))
  );
}
export type SummaryLead = {
  id: string;
  createdAt: Date | string;
  assignedUserId: string | null;
  originId: string | null;
  origin: { name: string } | null;
  assignedUser: { name: string | null; email: string } | null;
  pipelineEntries: {
    stageId: string;
    stage: { name: string };
    value: number;
    status: string;
    lostStatus: { reason: string } | null;
  }[];
};
export function overview(leads: SummaryLead[]) {
  const stages = new Map<string, { count: number; value: number }>();
  const origins = new Map<string, number>();
  const losses = new Map<string, number>();
  let active = 0,
    value = 0,
    won = 0,
    sales = 0,
    converted = 0,
    lost = 0,
    open = 0;
  for (const lead of leads) {
    let hasOpen = false,
      hasSale = false;
    for (const entry of lead.pipelineEntries) {
      const status = opportunityStatus(entry.status, entry.stage.name);
      if (status === 'OPEN') {
        hasOpen = true;
        const group = stages.get(entry.stageId) || { count: 0, value: 0 };
        group.count++;
        group.value += entry.value;
        stages.set(entry.stageId, group);
        open++;
        value += entry.value;
      } else if (status === 'LOST') {
        const reason = entry.lostStatus?.reason || 'Motivo não informado';
        losses.set(reason, (losses.get(reason) || 0) + 1);
        lost++;
      } else if (status === 'WON') {
        won++;
        sales += entry.value;
        hasSale = true;
      } else if (status === 'ARCHIVED' && stageOutcome(entry.stage.name) === 'WON') {
        // O indicador histórico do projeto inclui contatos com venda arquivada.
        hasSale = true;
      }
    }
    if (hasSale) converted++;
    if (hasOpen) {
      active++;
      const source = lead.origin?.name || 'Sem origem';
      origins.set(source, (origins.get(source) || 0) + 1);
    }
  }
  return { active, open, value, won, sales, converted, lost, stages, origins, losses };
}
