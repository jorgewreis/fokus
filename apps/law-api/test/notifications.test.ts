import { describe, expect, it } from 'vitest';
import { taskNotices } from '../src/notifications.js';

const now = new Date('2026-12-04T15:00:00.000Z');
const task = (dueAt: string | null, extra: { mine?: boolean; pending?: boolean } = {}) =>
  ({ id: 'task', dueAt: dueAt ? new Date(dueAt) : null, mine: true, pending: false, assigneeSubject: 'someone', ...extra });
const types = (notices: { type: string }[]) => notices.map((notice) => notice.type);

describe('notices of a task', () => {
  it('warns of a deadline within three days of the unit calendar and of a missed one', () => {
    expect(types(taskNotices(task('2026-12-07T15:00:00.000Z'), false, now))).toEqual(['due_soon', 'assignment']);
    expect(types(taskNotices(task('2026-12-08T15:00:00.000Z'), false, now))).toEqual(['assignment']);
    expect(types(taskNotices(task('2026-12-03T15:00:00.000Z'), false, now))).toEqual(['overdue', 'assignment']);
    expect(types(taskNotices(task(null), false, now))).toEqual(['assignment']);
  });

  it('asks only those who confirm, and says nothing of deadlines to others', () => {
    const indicated = task('2026-12-01T15:00:00.000Z', { mine: false, pending: true });
    expect(types(taskNotices(indicated, true, now))).toEqual(['confirmation']);
    expect(taskNotices(indicated, false, now)).toEqual([]);
  });

  it('tells the assignee, once per level, that the priority was raised for being late', () => {
    const raised = (priority: string) => taskNotices({ ...task('2026-12-10T15:00:00.000Z'), raisedTo: priority }, false, now);
    expect(types(raised('high'))).toEqual(['assignment', 'priority_raised']);
    expect(raised('high')[1]!.key).not.toBe(raised('urgent')[1]!.key);
    expect(types(taskNotices({ ...task('2026-12-10T15:00:00.000Z'), raisedTo: null }, false, now))).toEqual(['assignment']);
  });

  it('warns of a stage past its maximum time to whoever the model says, once per entry in the stage', () => {
    const late = (stageNotify: 'assignee' | 'lead' | 'both' | 'nobody', mine: boolean, canConfirm: boolean, stageKey = '1:100') =>
      types(taskNotices({ ...task('2026-12-20T15:00:00.000Z', { mine }), stageOverdue: true, stageNotify, stageKey }, canConfirm, now)).filter((type) => type === 'stage_overdue');
    expect(late('assignee', true, false)).toEqual(['stage_overdue']);
    expect(late('assignee', false, true)).toEqual([]);
    expect(late('lead', false, true)).toEqual(['stage_overdue']);
    expect(late('lead', true, false)).toEqual([]);
    expect(late('both', true, true)).toEqual(['stage_overdue']);
    expect(late('nobody', true, true)).toEqual([]);
    const key = (stageKey: string) => taskNotices({ ...task('2026-12-20T15:00:00.000Z'), stageOverdue: true, stageNotify: 'assignee', stageKey }, false, now)
      .find((notice) => notice.type === 'stage_overdue')!.key;
    expect(key('1:100')).not.toBe(key('2:100'));
    expect(key('1:100')).not.toBe(key('1:200'));
  });

  it('becomes new again when the deadline changes', () => {
    const [first] = taskNotices(task('2026-12-05T15:00:00.000Z'), false, now);
    const [second] = taskNotices(task('2026-12-06T15:00:00.000Z'), false, now);
    expect(first!.key).not.toBe(second!.key);
    // Both fall on the same UTC date and on different days in the unit.
    const [late] = taskNotices(task('2026-12-05T23:00:00-03:00'), false, now);
    const [noon] = taskNotices(task('2026-12-06T12:00:00-03:00'), false, now);
    expect(late!.key).not.toBe(noon!.key);
  });

  it('keeps the key short and ASCII for any subject, and new for another person', () => {
    const key = (assigneeSubject: string) => taskNotices({ ...task(null, { mine: false, pending: true }), assigneeSubject }, true, now)[0]!.key;
    expect(key('José'.repeat(60))).toMatch(/^[ -~]{1,190}$/);
    expect(key('José')).not.toBe(key('Jose'));
  });
});
