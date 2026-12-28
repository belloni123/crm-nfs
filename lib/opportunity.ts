// Resultado comercial por funil. O banco histórico registra vendas como ACTIVE.
export function stageOutcome(name: string) {
  switch (name.trim().toLowerCase().replace(/\s+/g, ' ')) {
    case 'fechado (ganho)':
    case 'fechado':
    case 'ganho':
    case 'won':
      return 'WON';
    case 'perdido':
    case 'fechado (perdido)':
    case 'lost':
      return 'LOST';
    default:
      return 'OPEN';
  }
}

export function opportunityStatus(status: string, stageName: string) {
  return status === 'ACTIVE' ? stageOutcome(stageName) : status;
}

export function opportunityFilters(stages: { id: string; name: string }[]) {
  const won = stages.filter(s => stageOutcome(s.name) === 'WON').map(s => s.id);
  const lost = stages.filter(s => stageOutcome(s.name) === 'LOST').map(s => s.id);
  return {
    OPEN: { status: 'ACTIVE', stageId: { notIn: [...won, ...lost] } },
    WON: { status: 'ACTIVE', stageId: { in: won } },
    LOST: { OR: [{ status: 'LOST' }, { status: 'ACTIVE', stageId: { in: lost } }] },
  };
}
