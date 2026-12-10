import { Schema, type Node as PMNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import {
  buildMoveTransaction,
  getHandleBounds,
  type DraggableBlock,
  type MoveNodeSpec,
} from '../blockDrag';

const testSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    bulletList: { group: 'block', content: 'listItem+' },
    orderedList: { group: 'block', content: 'listItem+' },
    listItem: { content: 'paragraph (bulletList | orderedList)*' },
    indentTask: {
      group: 'block',
      content: 'text*',
      attrs: {
        id: { default: '' },
        indent: { default: 0 },
      },
    },
    text: {},
  },
});

function buildSpecsFromDoc(doc: PMNode): MoveNodeSpec[] {
  const top: Array<{ pos: number; endPos: number; node: PMNode }> = [];
  doc.forEach((node, offset) => {
    top.push({ pos: offset, endPos: offset + node.nodeSize, node });
  });

  const out: MoveNodeSpec[] = [];

  const walkList = (
    listNode: PMNode,
    listPos: number,
    depth: number,
    parentPos: number | null,
    rootBlockPos: number,
    rootBlockEndPos: number,
  ) => {
    const listEndPos = listPos + listNode.nodeSize;
    const listType =
      listNode.type.name === 'orderedList' ? 'orderedList' : 'bulletList';
    listNode.forEach((item, offset) => {
      const pos = listPos + 1 + offset;
      const endPos = pos + item.nodeSize;
      out.push({
        kind: 'listItem',
        pos,
        endPos,
        subtreeEndPos: endPos,
        node: item,
        indent: depth,
        parentPos,
        rootBlockPos,
        rootBlockEndPos,
        listPos,
        listEndPos,
        listType,
        listChildCount: listNode.childCount,
      });
      item.forEach((child, subOffset) => {
        if (
          child.type.name === 'bulletList' ||
          child.type.name === 'orderedList'
        ) {
          walkList(
            child,
            pos + 1 + subOffset,
            depth + 1,
            pos,
            rootBlockPos,
            rootBlockEndPos,
          );
        }
      });
    });
  };

  for (let i = 0; i < top.length; i += 1) {
    const entry = top[i];
    if (
      entry.node.type.name === 'bulletList' ||
      entry.node.type.name === 'orderedList'
    ) {
      walkList(entry.node, entry.pos, 0, null, entry.pos, entry.endPos);
      continue;
    }

    if (typeof entry.node.attrs?.indent === 'number') {
      const myIndent = Number(entry.node.attrs.indent);
      let subtreeEndPos = entry.endPos;
      for (let j = i + 1; j < top.length; j += 1) {
        if (top[j].node.type.name !== entry.node.type.name) break;
        if (Number(top[j].node.attrs.indent) <= myIndent) break;
        subtreeEndPos = top[j].endPos;
      }
      let parentPos: number | null = null;
      for (let j = i - 1; j >= 0; j -= 1) {
        if (top[j].node.type.name !== entry.node.type.name) break;
        if (Number(top[j].node.attrs.indent) < myIndent) {
          parentPos = top[j].pos;
          break;
        }
      }
      out.push({
        kind: 'indentable',
        pos: entry.pos,
        endPos: entry.endPos,
        subtreeEndPos,
        node: entry.node,
        indent: myIndent,
        parentPos,
        rootBlockPos: entry.pos,
        rootBlockEndPos: subtreeEndPos,
      });
      continue;
    }

    out.push({
      kind: 'block',
      pos: entry.pos,
      endPos: entry.endPos,
      subtreeEndPos: entry.endPos,
      node: entry.node,
      indent: 0,
      parentPos: null,
      rootBlockPos: entry.pos,
      rootBlockEndPos: entry.endPos,
    });
  }

  return out;
}

function makeTask(id: string, text: string, indent = 0): PMNode {
  return testSchema.nodes.indentTask.create(
    { id, indent },
    text ? [testSchema.text(text)] : [],
  );
}

function makePara(text: string): PMNode {
  return testSchema.nodes.paragraph.create(
    null,
    text ? [testSchema.text(text)] : [],
  );
}

function makeListItem(text: string, nestedList?: PMNode): PMNode {
  return testSchema.nodes.listItem.create(
    null,
    nestedList ? [makePara(text), nestedList] : [makePara(text)],
  );
}

function summarizeTasks(doc: PMNode): Array<{ id: string; indent: number; text: string }> {
  const rows: Array<{ id: string; indent: number; text: string }> = [];
  doc.forEach((n) => {
    rows.push({
      id: String(n.attrs.id ?? n.type.name),
      indent: Number(n.attrs.indent ?? 0),
      text: n.textContent,
    });
  });
  return rows;
}

function summarizeList(list: PMNode): unknown[] {
  const items: unknown[] = [];
  list.forEach((li) => {
    let text = '';
    let children: unknown[] | undefined;
    li.forEach((child) => {
      if (child.type.name === 'paragraph') text = child.textContent;
      if (child.type.name === 'bulletList' || child.type.name === 'orderedList') {
        children = summarizeList(child);
      }
    });
    items.push(children ? { text, children } : text);
  });
  return items;
}

describe('blockDrag getHandleBounds', () => {
  const containerRect = {
    top: 100,
    left: 200,
    right: 800,
    bottom: 900,
    width: 600,
    height: 800,
  } as DOMRect;

  function mockBlock(
    height: number,
    overrides: Partial<DraggableBlock> = {},
  ): DraggableBlock {
    const ownRect = {
      top: 150,
      left: 232,
      right: 768,
      bottom: 150 + height,
      width: 536,
      height,
    } as DOMRect;
    return {
      kind: 'block',
      pos: 0,
      endPos: 10,
      subtreeEndPos: 10,
      subtreeCount: 1,
      node: makePara('Hello'),
      index: 0,
      indent: 0,
      parentPos: null,
      rootBlockPos: 0,
      rootBlockEndPos: 10,
      hasChildren: false,
      contentInsetPx: 0,
      isRtl: false,
      dom: {} as HTMLElement,
      rect: ownRect,
      ownRect,
      label: 'Hello',
      ...overrides,
    };
  }

  it('matches the associated block height and flags tall blocks (>44px) for a vertical rail', () => {
    const shortBounds = getHandleBounds(mockBlock(28), containerRect);
    expect(shortBounds.height).toBe(28);
    expect(shortBounds.isTall).toBe(false);
    expect(shortBounds.left).toBe(4);

    const tallBounds = getHandleBounds(mockBlock(96), containerRect);
    expect(tallBounds.height).toBe(92);
    expect(tallBounds.isTall).toBe(true);
    expect(tallBounds.top).toBe(52);
  });

  it('mirrors handle position to the right edge for RTL blocks', () => {
    const rtlBounds = getHandleBounds(
      mockBlock(40, { isRtl: true }),
      containerRect,
    );
    expect(rtlBounds.left).toBe(570);
  });
});

describe('blockDrag buildMoveTransaction — indentable task subtrees', () => {
  it('moves a parent task and its subtasks intact when nested inside another task', () => {
    const doc = testSchema.nodes.doc.create(null, [
      makeTask('a', 'Parent A', 0),
      makeTask('a1', 'Child A1', 1),
      makeTask('b', 'Target B', 0),
    ]);
    const state = EditorState.create({ doc });
    const specs = buildSpecsFromDoc(state.doc);

    // Drag Parent A (+ Child A1) inside Target B
    const tr = buildMoveTransaction(state, specs[0], specs[2], 'inside');
    expect(tr).not.toBeNull();
    const nextDoc = state.apply(tr!).doc;

    expect(summarizeTasks(nextDoc)).toEqual([
      { id: 'b', indent: 0, text: 'Target B' },
      { id: 'a', indent: 1, text: 'Parent A' },
      { id: 'a1', indent: 2, text: 'Child A1' },
    ]);
  });

  it('places a task after a parent subtree without stealing the parent’s children', () => {
    const doc = testSchema.nodes.doc.create(null, [
      makeTask('a', 'Parent A', 0),
      makeTask('a1', 'Child A1', 1),
      makeTask('b', 'Task B', 0),
      makeTask('c', 'Task C', 0),
    ]);
    const state = EditorState.create({ doc });
    const specs = buildSpecsFromDoc(state.doc);

    // Drag Task C after Parent A -> should land after Child A1 at indent 0
    const tr = buildMoveTransaction(state, specs[3], specs[0], 'after');
    expect(tr).not.toBeNull();
    const nextDoc = state.apply(tr!).doc;

    expect(summarizeTasks(nextDoc)).toEqual([
      { id: 'a', indent: 0, text: 'Parent A' },
      { id: 'a1', indent: 1, text: 'Child A1' },
      { id: 'c', indent: 0, text: 'Task C' },
      { id: 'b', indent: 0, text: 'Task B' },
    ]);
  });

  it('outdents a child task cleanly when placed after its parent', () => {
    const doc = testSchema.nodes.doc.create(null, [
      makeTask('a', 'Parent A', 0),
      makeTask('a1', 'Child A1', 1),
    ]);
    const state = EditorState.create({ doc });
    const specs = buildSpecsFromDoc(state.doc);

    const tr = buildMoveTransaction(state, specs[1], specs[0], 'after');
    expect(tr).not.toBeNull();
    const nextDoc = state.apply(tr!).doc;

    expect(summarizeTasks(nextDoc)).toEqual([
      { id: 'a', indent: 0, text: 'Parent A' },
      { id: 'a1', indent: 0, text: 'Child A1' },
    ]);
  });

  it('blocks cyclic drops of a parent task onto its own child', () => {
    const doc = testSchema.nodes.doc.create(null, [
      makeTask('a', 'Parent A', 0),
      makeTask('a1', 'Child A1', 1),
    ]);
    const state = EditorState.create({ doc });
    const specs = buildSpecsFromDoc(state.doc);

    expect(buildMoveTransaction(state, specs[0], specs[1], 'inside')).toBeNull();
    expect(buildMoveTransaction(state, specs[0], specs[1], 'after')).toBeNull();
  });

  it('normalizes root indent to 0 when dragging a nested task before a plain paragraph', () => {
    const doc = testSchema.nodes.doc.create(null, [
      makePara('Intro'),
      makeTask('a', 'Parent A', 0),
      makeTask('a1', 'Child A1', 1),
      makeTask('a1a', 'Grandchild', 2),
    ]);
    const state = EditorState.create({ doc });
    const specs = buildSpecsFromDoc(state.doc);

    // Drag Child A1 (+ Grandchild) before Intro
    const tr = buildMoveTransaction(state, specs[2], specs[0], 'before');
    expect(tr).not.toBeNull();
    const nextDoc = state.apply(tr!).doc;

    expect(summarizeTasks(nextDoc)).toEqual([
      { id: 'a1', indent: 0, text: 'Child A1' },
      { id: 'a1a', indent: 1, text: 'Grandchild' },
      { id: 'paragraph', indent: 0, text: 'Intro' },
      { id: 'a', indent: 0, text: 'Parent A' },
    ]);
  });
});

describe('blockDrag buildMoveTransaction — nested bullet & numbered lists', () => {
  it('nests a sibling listItem inside another listItem and cleans up empty nested lists on outdent', () => {
    const list = testSchema.nodes.bulletList.create(null, [
      makeListItem('One'),
      makeListItem('Two'),
    ]);
    const doc = testSchema.nodes.doc.create(null, [list]);
    let state = EditorState.create({ doc });
    let specs = buildSpecsFromDoc(state.doc);

    // Nest "Two" inside "One"
    const nestTr = buildMoveTransaction(state, specs[1], specs[0], 'inside');
    expect(nestTr).not.toBeNull();
    state = state.apply(nestTr!);
    expect(summarizeList(state.doc.firstChild!)).toEqual([
      { text: 'One', children: ['Two'] },
    ]);

    // Outdent "Two" back after "One" (sole child -> removes empty nested <ul>)
    specs = buildSpecsFromDoc(state.doc);
    const outdentTr = buildMoveTransaction(state, specs[1], specs[0], 'after');
    expect(outdentTr).not.toBeNull();
    state = state.apply(outdentTr!);
    expect(summarizeList(state.doc.firstChild!)).toEqual(['One', 'Two']);
  });

  it('moves a parent listItem together with its nested children intact', () => {
    const nested = testSchema.nodes.orderedList.create(null, [
      makeListItem('Sub 1'),
      makeListItem('Sub 2'),
    ]);
    const list = testSchema.nodes.orderedList.create(null, [
      makeListItem('First', nested),
      makeListItem('Second'),
    ]);
    const doc = testSchema.nodes.doc.create(null, [list]);
    const state = EditorState.create({ doc });
    const specs = buildSpecsFromDoc(state.doc);

    // specs: [First (0), Sub 1 (1), Sub 2 (2), Second (3)]
    const tr = buildMoveTransaction(state, specs[0], specs[3], 'after');
    expect(tr).not.toBeNull();
    const nextDoc = state.apply(tr!).doc;
    expect(summarizeList(nextDoc.firstChild!)).toEqual([
      'Second',
      { text: 'First', children: ['Sub 1', 'Sub 2'] },
    ]);
  });

  it('blocks cyclic drops of a listItem onto its own nested descendant', () => {
    const nested = testSchema.nodes.bulletList.create(null, [
      makeListItem('Child'),
    ]);
    const list = testSchema.nodes.bulletList.create(null, [
      makeListItem('Parent', nested),
    ]);
    const doc = testSchema.nodes.doc.create(null, [list]);
    const state = EditorState.create({ doc });
    const specs = buildSpecsFromDoc(state.doc);

    expect(buildMoveTransaction(state, specs[0], specs[1], 'inside')).toBeNull();
    expect(buildMoveTransaction(state, specs[0], specs[1], 'after')).toBeNull();
  });

  it('converts a plain paragraph into a nested listItem when dropped inside a bullet', () => {
    const list = testSchema.nodes.bulletList.create(null, [
      makeListItem('Parent bullet'),
    ]);
    const doc = testSchema.nodes.doc.create(null, [
      list,
      makePara('Loose note'),
    ]);
    const state = EditorState.create({ doc });
    const specs = buildSpecsFromDoc(state.doc);

    // Drag "Loose note" inside "Parent bullet"
    const tr = buildMoveTransaction(state, specs[1], specs[0], 'inside');
    expect(tr).not.toBeNull();
    const nextDoc = state.apply(tr!).doc;
    expect(nextDoc.childCount).toBe(1);
    expect(summarizeList(nextDoc.firstChild!)).toEqual([
      { text: 'Parent bullet', children: ['Loose note'] },
    ]);
  });
});
