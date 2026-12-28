import test from 'node:test';
import assert from 'node:assert/strict';
import { allFilters, deadline, matchesLead, overview, type SummaryLead } from '../lib/commercial';

const lead: SummaryLead = {
  id: 'a',
  createdAt: '2026-12-22T03:00:00Z',
  assignedUserId: null,
  assignedUser: null,
  originId: 'o',
  origin: { name: 'Site' },
  pipelineEntries: [],
};
function entry(stageId: string, value: number, status = 'ACTIVE') {
  return { stageId, stage: { name: stageId }, value, status, lostStatus: null };
}
test('contato em dois funis conta uma vez e soma as duas oportunidades abertas', () => {
  const result = overview([
    { ...lead, pipelineEntries: [entry('Início', 100), entry('Proposta', 300), entry('Fechado', 500)] },
  ]);
  assert.deepEqual(
    [result.active, result.open, result.value, result.converted, result.sales],
    [1, 2, 400, 1, 500],
  );
  assert.deepEqual(result.stages.get('Proposta'), { count: 1, value: 300 });
  assert.equal(result.origins.get('Site'), 1);
});
test('vendas, perdas e arquivados zeram a carteira e mantêm a conversão por contato', () => {
  const result = overview([
    { ...lead, pipelineEntries: [entry('Fechado', 100), entry('Ganho', 200)] },
    { ...lead, id: 'b', pipelineEntries: [entry('Ganho', 300, 'ARCHIVED')] },
    {
      ...lead,
      id: 'c',
      pipelineEntries: [
        entry('Perdido', 40),
        { ...entry('Ganho', 20, 'LOST'), lostStatus: { reason: 'Prazo' } },
      ],
    },
  ]);
  assert.deepEqual(
    [result.active, result.open, result.value, result.converted, result.sales, result.won, result.lost],
    [0, 0, 0, 2, 300, 2, 2],
  );
  assert.equal(result.losses.get('Prazo'), 1);
  assert.equal(result.losses.get('Motivo não informado'), 1);
  assert.equal(result.stages.size, 0);
  assert.equal(overview([]).active, 0);
});
const now = Date.parse('2026-12-28T21:30:00Z');
test('período de entrada inclui o dia inicial em São Paulo e combina os filtros', () => {
  const filters = { owner: 'none', source: 'o', period: '7' };
  assert.ok(matchesLead(lead, filters, now));
  assert.ok(!matchesLead({ ...lead, createdAt: '2026-12-22T02:59:59Z' }, filters, now));
  assert.ok(!matchesLead({ ...lead, assignedUserId: 'x' }, filters, now));
  assert.ok(!matchesLead({ ...lead, originId: null }, filters, now));
  assert.ok(matchesLead(lead, allFilters, now));
});
test('prazo distingue tarefa atrasada, sem prazo e virada de dia local', () => {
  assert.equal(deadline(null, now).late, false);
  assert.equal(deadline('2026-12-28T21:29:59Z', now).late, true);
  assert.equal(deadline('2026-12-29T02:59:59Z', now).label, 'Hoje');
  assert.equal(deadline('2026-12-29T03:00:00Z', now).label, 'Amanhã');
});
