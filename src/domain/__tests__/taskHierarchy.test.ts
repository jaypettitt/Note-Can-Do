import { describe, expect, it } from 'vitest';
import {
  getEffectiveTaskChecked,
  getTaskHierarchyInfo,
  resetChecklistSubtree,
  toggleTaskWithCascade,
} from '../taskEngine';
import type { DocBlock } from '../../types/doc';

describe('taskHierarchy', () => {
  it('cascades parent completion downward, keeps parent open when children finish, and re-opens parent when a child unchecks', () => {
    const blocks: DocBlock[] = [
      { id: 'p', type: 'task', text: 'Decorate the Christmas tree', indent: 0, checked: false },
      { id: 'c1', type: 'task', text: 'Untangle fairy lights', indent: 1, checked: true },
      { id: 'c2', type: 'task', text: 'Buy tree decorations at the shops', indent: 1, checked: false },
    ];

    // Completing the last child does NOT auto-complete the parent
    const afterChildDone = toggleTaskWithCascade(blocks, 'c2');
    expect(afterChildDone[0].checked).toBe(false);
    expect(afterChildDone[1].checked).toBe(true);
    expect(afterChildDone[2].checked).toBe(true);

    // Once all children are done, the parent itself becomes actionable
    expect(getTaskHierarchyInfo(afterChildDone, 0)).toEqual({
      isLeaf: false,
      isActionable: true,
      childDone: 2,
      childTotal: 2,
    });

    // Completing the parent cascades downward to all children
    const withOpenChild = toggleTaskWithCascade(afterChildDone, 'c2');
    expect(withOpenChild[2].checked).toBe(false);
    const afterParentDone = toggleTaskWithCascade(withOpenChild, 'p');
    expect(afterParentDone[0].checked).toBe(true);
    expect(afterParentDone[1].checked).toBe(true);
    expect(afterParentDone[2].checked).toBe(true);

    // Unchecking the parent preserves already-completed children
    const afterParentUncheck = toggleTaskWithCascade(afterParentDone, 'p');
    expect(afterParentUncheck[0].checked).toBe(false);
    expect(afterParentUncheck[1].checked).toBe(true);
    expect(afterParentUncheck[2].checked).toBe(true);

    // Re-opening a child under a completed parent re-opens the parent
    const afterChildReopen = toggleTaskWithCascade(afterParentDone, 'c1');
    expect(afterChildReopen[0].checked).toBe(false);
    expect(afterChildReopen[1].checked).toBe(false);
    expect(afterChildReopen[2].checked).toBe(true);
  });

  it('identifies actionable leaves before unfinished parent tasks', () => {
    const blocks: DocBlock[] = [
      { id: 'p', type: 'task', text: 'Milestone', indent: 0, checked: false },
      { id: 'c1', type: 'task', text: 'Subtask 1', indent: 1, checked: true },
      { id: 'c2', type: 'task', text: 'Subtask 2', indent: 1, checked: false },
      { id: 'solo', type: 'task', text: 'Standalone leaf', indent: 0, checked: false },
    ];

    expect(getTaskHierarchyInfo(blocks, 0)).toEqual({
      isLeaf: false,
      isActionable: false,
      childDone: 1,
      childTotal: 2,
    });
    expect(getTaskHierarchyInfo(blocks, 1).isLeaf).toBe(true);
    expect(getTaskHierarchyInfo(blocks, 2).isLeaf).toBe(true);
    expect(getTaskHierarchyInfo(blocks, 3).isLeaf).toBe(true);
  });

  it('sleeps repeating tasks after completion and wakes them automatically on the next cycle', () => {
    const blocks: DocBlock[] = [
      {
        id: 'rep1',
        type: 'task',
        text: 'Put recycling bins out',
        indent: 0,
        checked: false,
        meta: { tags: ['home'], repeat: { kind: 'weekly' }, links: [] },
      },
    ];

    const afterDone = toggleTaskWithCascade(blocks, 'rep1', '2026-11-22');
    expect(afterDone[0].checked).toBe(true);
    expect(afterDone[0].meta?.nextEligibleDate).toBe('2026-11-29');

    // Still sleeping 3 days later
    expect(getEffectiveTaskChecked(afterDone[0], '2026-11-25')).toEqual({
      checked: true,
      isSleepingRepeat: true,
    });

    // Automatically wakes up on Nov 29
    expect(getEffectiveTaskChecked(afterDone[0], '2026-11-29')).toEqual({
      checked: false,
      isSleepingRepeat: false,
    });
  });

  it('resets a checklist subtree cleanly without affecting unrelated tasks', () => {
    const blocks: DocBlock[] = [
      { id: 'p', type: 'task', text: 'Weekly review', indent: 0, checked: true },
      { id: 'c1', type: 'task', text: 'Check inbox', indent: 1, checked: true },
      { id: 'c2', type: 'task', text: 'Review calendar', indent: 1, checked: true },
      { id: 'other', type: 'task', text: 'Unrelated task', indent: 0, checked: true },
    ];

    const reset = resetChecklistSubtree(blocks, 'p');
    expect(reset[0].checked).toBe(false);
    expect(reset[1].checked).toBe(false);
    expect(reset[2].checked).toBe(false);
    expect(reset[3].checked).toBe(true);
  });
});
