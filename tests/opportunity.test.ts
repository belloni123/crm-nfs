import assert from 'node:assert/strict';
import test from 'node:test';
import { opportunityFilters, opportunityStatus, stageOutcome } from '../lib/opportunity';

test('vendas já gravadas como ACTIVE deixam de ser oportunidades abertas', () => {
  for (const stage of ['Fechado (Ganho)', ' Fechado ', 'FECHADO  (GANHO)', 'Ganho', 'Won']) {
    assert.equal(opportunityStatus('ACTIVE', stage), 'WON');
  }
  assert.equal(opportunityStatus('ACTIVE', 'Proposta Enviada'), 'OPEN');
  assert.equal(stageOutcome('Pré-fechado'), 'OPEN');
  assert.equal(stageOutcome('Aguardando fechamento'), 'OPEN');
});

test('perdas saem do quadro pelo status ou pela etapa e arquivados permanecem separados', () => {
  for (const stage of ['Perdido', 'Fechado (Perdido)', 'Lost']) {
    assert.equal(opportunityStatus('ACTIVE', stage), 'LOST');
    assert.equal(opportunityStatus('ARCHIVED', stage), 'ARCHIVED');
  }
  assert.equal(opportunityStatus('LOST', 'Fechado'), 'LOST');
  assert.equal(opportunityStatus('LOST', 'Proposta'), 'LOST');
  assert.equal(opportunityStatus('ARCHIVED', 'Fechado'), 'ARCHIVED');
});

test('as consultas excluem somente os IDs de etapas finais, inclusive em funis distintos', () => {
  const filters = opportunityFilters([
    { id: 'a', name: 'Fechado' }, { id: 'b', name: 'Perdido' },
    { id: 'c', name: 'Em contato' }, { id: 'd', name: 'Fechado (Ganho)' },
  ]);
  assert.deepEqual(filters.OPEN, { status: 'ACTIVE', stageId: { notIn: ['a', 'd', 'b'] } });
  assert.deepEqual(filters.WON, { status: 'ACTIVE', stageId: { in: ['a', 'd'] } });
  assert.deepEqual(filters.LOST.OR, [{ status: 'LOST' }, { status: 'ACTIVE', stageId: { in: ['b'] } }]);
  assert.deepEqual(opportunityFilters([]).OPEN.stageId.notIn, []);
});
