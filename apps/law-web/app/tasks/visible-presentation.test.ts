import { describe, expect, it } from 'vitest';
import type { LawTaskListRow, WorkItemConfidentialityLevel } from '@fokus/contracts';
import {
  canPresentItem,
  presentVisibleTaskList,
  presentedCountsMatchItems,
  type PresentationSourceItem,
  type PresentationViewer,
} from './visible-presentation';

function row(
  id: string,
  level: WorkItemConfidentialityLevel,
  expeditionId: string | null,
  extras: Partial<LawTaskListRow> = {},
): LawTaskListRow {
  return {
    id,
    spaceId: 'space-synthetic',
    expeditionId,
    cnj: `000000${level}-00.2026.8.05.0001`,
    title: `Tarefa sintética grau ${level}`,
    type: { code: 'task', name: 'Tarefa' },
    stage: { code: 'open', name: 'Aberta', category: 'open' },
    nextStages: [],
    assignee: null,
    assignmentPending: false,
    allowSelfClaimWhenAllocated: false,
    document: null,
    dueAt: null,
    dueStatus: 'upcoming',
    daysUntilDue: 5,
    priority: 'medium',
    legalPriorities: [],
    confidentialityLevel: level,
    updatedAt: '2026-12-01T12:00:00.000Z',
    ranking: { score: 0, criteria: [] },
    ...extras,
  };
}

function source(
  processId: string,
  level: WorkItemConfidentialityLevel,
  expeditionId: string | null,
  extras: Partial<LawTaskListRow> = {},
): PresentationSourceItem {
  return {
    processId,
    confidentialityLevel: level,
    group: {
      title: expeditionId ? `Expedição grau ${level}` : null,
      createdAt: expeditionId ? '2026-11-20T12:00:00.000Z' : null,
      origin: null,
      progress: level * 10,
    },
    row: row(`task-${level}-${processId}`, level, expeditionId, extras),
  };
}

/** Catálogo sintético: um item por grau 0–5, com atraso só no grau 3. */
const catalog: PresentationSourceItem[] = [
  source('proc-0', 0, null),
  source('proc-1', 1, 'exp-1'),
  source('proc-2', 2, 'exp-2'),
  source('proc-3', 3, 'exp-3', { dueStatus: 'overdue', daysUntilDue: -2, assignmentPending: true }),
  source('proc-4', 4, 'exp-4'),
  source('proc-5', 5, 'exp-5', { assignee: { subject: 'server-synthetic', displayName: 'Servidora Sintética' } }),
];

const server: PresentationViewer = {
  role: 'server',
  subject: 'server-synthetic',
  includedProcessIds: new Set(),
};

describe('canPresentItem', () => {
  it('lets judge and lead read every grade without inclusion', () => {
    for (const role of ['judge', 'lead'] as const) {
      const viewer: PresentationViewer = { role, subject: role, includedProcessIds: new Set() };
      for (const level of [0, 1, 2, 3, 4, 5] as const) {
        expect(canPresentItem({ processId: `p-${level}`, confidentialityLevel: level }, viewer)).toBe(true);
      }
    }
  });

  it('hides grades 2–5 from a server without inclusion and keeps 0–1', () => {
    expect(canPresentItem({ processId: 'proc-0', confidentialityLevel: 0 }, server)).toBe(true);
    expect(canPresentItem({ processId: 'proc-1', confidentialityLevel: 1 }, server)).toBe(true);
    for (const level of [2, 3, 4, 5] as const) {
      expect(canPresentItem({ processId: `proc-${level}`, confidentialityLevel: level }, server)).toBe(false);
    }
  });

  it('shows a grade 2–5 item only after explicit inclusion for that process', () => {
    for (const level of [2, 3, 4, 5] as const) {
      const processId = `proc-${level}`;
      const withInclusion: PresentationViewer = {
        ...server,
        includedProcessIds: new Set([processId]),
      };
      expect(canPresentItem({ processId, confidentialityLevel: level }, withInclusion)).toBe(true);
      expect(canPresentItem({ processId: 'other', confidentialityLevel: level }, withInclusion)).toBe(false);
    }
  });

  it('requires a time-limited inclusion for the administrator on grades 2–5', () => {
    const admin: PresentationViewer = {
      role: 'administrator',
      subject: 'admin-synthetic',
      includedProcessIds: new Set(['proc-3']),
    };
    expect(canPresentItem({ processId: 'proc-3', confidentialityLevel: 3 }, admin)).toBe(false);
    expect(canPresentItem(
      { processId: 'proc-3', confidentialityLevel: 3 },
      { ...admin, timeLimitedInclusionProcessIds: new Set(['proc-3']) },
    )).toBe(true);
    expect(canPresentItem({ processId: 'proc-1', confidentialityLevel: 1 }, admin)).toBe(false);
  });
});

describe('presentVisibleTaskList', () => {
  it('drops unauthorized grades 2–5 from rows, groups and presented counts', () => {
    const list = presentVisibleTaskList(catalog, server);
    expect(list.items.map((item) => item.confidentialityLevel)).toEqual([0, 1]);
    expect(list.items.some((item) => item.title.includes('grau 3'))).toBe(false);
    expect(list.groups.map((group) => group.expeditionId)).toEqual([null, 'exp-1']);
    expect(list.groups.some((group) => group.expeditionId === 'exp-3')).toBe(false);
    expect(list.total).toBe(2);
    expect(list.visibleTotal).toBe(2);
    expect(list.quickCounts).toEqual({ mine: 0, overdue: 0, dueToday: 0, pendingConfirmation: 0 });
    expect(presentedCountsMatchItems(list)).toBe(true);
  });

  it('includes a restricted grade after synthetic inclusion and recounts groups', () => {
    const list = presentVisibleTaskList(catalog, {
      ...server,
      includedProcessIds: new Set(['proc-3']),
    });
    expect(list.items.map((item) => item.confidentialityLevel)).toEqual([0, 1, 3]);
    expect(list.items.some((item) => item.id.includes('proc-3'))).toBe(true);
    expect(list.groups.some((group) => group.expeditionId === 'exp-3' && group.total === 1 && group.overdue === 1)).toBe(true);
    expect(list.quickCounts).toEqual({ mine: 0, overdue: 1, dueToday: 0, pendingConfirmation: 1 });
    expect(list.total).toBe(3);
    expect(presentedCountsMatchItems(list)).toBe(true);
  });

  it('lets the lead present every synthetic grade in counts and rows', () => {
    const list = presentVisibleTaskList(catalog, {
      role: 'lead',
      subject: 'lead-synthetic',
      includedProcessIds: new Set(),
    });
    expect(list.items).toHaveLength(6);
    expect(list.visibleTotal).toBe(6);
    expect(list.groups).toHaveLength(6);
    expect(list.quickCounts.overdue).toBe(1);
    expect(list.quickCounts.mine).toBe(0);
    expect(presentedCountsMatchItems(list)).toBe(true);
  });

  it('keeps administrator without temporary inclusion off grades 2–5 and grade 1', () => {
    const list = presentVisibleTaskList(catalog, {
      role: 'administrator',
      subject: 'admin-synthetic',
      includedProcessIds: new Set(['proc-2', 'proc-3', 'proc-4', 'proc-5']),
    });
    expect(list.items.map((item) => item.confidentialityLevel)).toEqual([0]);
    expect(list.quickCounts).toEqual({ mine: 0, overdue: 0, dueToday: 0, pendingConfirmation: 0 });
    expect(presentedCountsMatchItems(list)).toBe(true);
  });
});
