import type {
  LawTaskList,
  LawTaskListGroup,
  LawTaskListRow,
  WorkItemConfidentialityLevel,
} from '@fokus/contracts';

/**
 * Contrato de apresentação (piloto, REI-639): espelha a regra de sigilo da REI-533
 * só para dados sintéticos. Não é autorização de produção — o servidor continua
 * obrigatório antes de dados reais.
 */
export type PresentationRole = 'administrator' | 'judge' | 'lead' | 'server';

export type PresentationViewer = {
  role: PresentationRole;
  /** Identidade sintética usada em contagens "Minhas". */
  subject: string;
  /** Processos com inclusão ativa para este visualizador. */
  includedProcessIds: ReadonlySet<string>;
  /**
   * Inclusões com prazo (obrigatórias para administrador nos graus 2–5).
   * Ausente = nenhuma inclusão temporária.
   */
  timeLimitedInclusionProcessIds?: ReadonlySet<string>;
};

export type PresentationSourceItem = {
  processId: string;
  confidentialityLevel: WorkItemConfidentialityLevel;
  /** Metadados do grupo de expedição preservados na projeção. */
  group: Pick<LawTaskListGroup, 'title' | 'createdAt' | 'origin' | 'progress'> & { step?: LawTaskListGroup['step']; document?: LawTaskListGroup['document'] };
  row: LawTaskListRow;
};

const readsEveryGrade = (role: PresentationRole): boolean => role === 'judge' || role === 'lead';

/** Espelho sintético de canReadProcess (REI-533): graus 2–5 exigem inclusão individual. */
export function canPresentItem(
  item: Pick<PresentationSourceItem, 'processId' | 'confidentialityLevel'>,
  viewer: PresentationViewer,
): boolean {
  if (readsEveryGrade(viewer.role) || item.confidentialityLevel === 0) return true;
  if (item.confidentialityLevel === 1) return viewer.role === 'server';
  if (!viewer.includedProcessIds.has(item.processId)) return false;
  if (viewer.role !== 'administrator') return true;
  return Boolean(viewer.timeLimitedInclusionProcessIds?.has(item.processId));
}

function quickCountsOf(items: readonly LawTaskListRow[], subject: string): LawTaskList['quickCounts'] {
  let mine = 0;
  let overdue = 0;
  let dueToday = 0;
  let pendingConfirmation = 0;
  for (const item of items) {
    if (item.stage.category === 'completed' || item.stage.category === 'cancelled') continue;
    if (item.assignee?.subject === subject) mine += 1;
    if (item.dueStatus === 'overdue') overdue += 1;
    if (item.dueStatus === 'today') dueToday += 1;
    if (item.assignmentPending) pendingConfirmation += 1;
  }
  return { mine, overdue, dueToday, pendingConfirmation };
}

function groupsOf(visible: readonly PresentationSourceItem[]): LawTaskListGroup[] {
  const order: string[] = [];
  const buckets = new Map<string, {
    spaceId: string;
    expeditionId: string | null;
    title: string | null;
    createdAt: string | null;
    origin: string | null;
    progress: number;
    step: LawTaskListGroup['step'];
    document: LawTaskListGroup['document'];
    items: LawTaskListRow[];
  }>();

  for (const item of visible) {
    // Como no servidor, o grupo é do espaço e da expedição (REI-830).
    const key = `${item.row.spaceId}/${item.row.expeditionId ?? 'standalone'}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        spaceId: item.row.spaceId,
        expeditionId: item.row.expeditionId,
        title: item.group.title,
        createdAt: item.group.createdAt,
        origin: item.group.origin,
        progress: item.group.progress,
        step: item.group.step ?? null,
        document: item.group.document ?? null,
        items: [],
      };
      buckets.set(key, bucket);
      order.push(key);
    }
    bucket.items.push(item.row);
  }

  return order.map((key) => {
    const bucket = buckets.get(key)!;
    return {
      spaceId: bucket.spaceId,
      expeditionId: bucket.expeditionId,
      title: bucket.title,
      createdAt: bucket.createdAt,
      origin: bucket.origin,
      total: bucket.items.length,
      overdue: bucket.items.filter((row) => row.dueStatus === 'overdue').length,
      dueToday: bucket.items.filter((row) => row.dueStatus === 'today').length,
      progress: bucket.progress,
      step: bucket.step,
      document: bucket.document,
    };
  });
}

/**
 * Projeta o catálogo sintético na listagem apresentada: itens não autorizados
 * somem e as contagens (total, visibleTotal, quickCounts, grupos) consideram só o visível.
 */
export function presentVisibleTaskList(
  catalog: readonly PresentationSourceItem[],
  viewer: PresentationViewer,
  options: { page?: number; pageSize?: number } = {},
): LawTaskList {
  const visible = catalog.filter((item) => canPresentItem(item, viewer));
  const items = visible.map((item) => item.row);
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? 25;
  return {
    items,
    groups: groupsOf(visible),
    total: items.length,
    visibleTotal: items.length,
    page,
    pageSize,
    quickCounts: quickCountsOf(items, viewer.subject),
  };
}

/** Confere se as contagens apresentadas batem com os itens da página (contrato de UI). */
export function presentedCountsMatchItems(list: LawTaskList): boolean {
  if (list.items.length !== list.total) return false;
  if (list.visibleTotal < list.total) return false;
  const byGroup = new Map<string | null, number>();
  for (const item of list.items) {
    const key = item.expeditionId;
    byGroup.set(key, (byGroup.get(key) ?? 0) + 1);
  }
  if (list.groups.length !== byGroup.size) return false;
  for (const group of list.groups) {
    if ((byGroup.get(group.expeditionId) ?? 0) !== group.total) return false;
    const rows = list.items.filter((item) => item.expeditionId === group.expeditionId);
    if (rows.filter((row) => row.dueStatus === 'overdue').length !== group.overdue) return false;
    if (rows.filter((row) => row.dueStatus === 'today').length !== group.dueToday) return false;
  }
  return true;
}
