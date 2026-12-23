import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, it, vi } from 'vitest';
import { NcdTaskNode } from '../NcdTaskNode';
import { NcdBlockIdentity, NcdInlineTagPlugin } from '../ncdExtensions';

function createHeadlessTaskEditor(
  content: Record<string, unknown>,
  options?: {
    allTags?: string[];
    onAddTagOption?: (rawTag: string) => void;
    onTagAttached?: (tag: string) => void;
  },
) {
  // Strip NodeView for pure Node/Vitest headless test environment
  const HeadlessNcdTask = NcdTaskNode.extend({
    addNodeView: () => null,
  });

  return new Editor({
    element: null,
    extensions: [
      StarterKit.configure({
        link: false,
        underline: false,
      }),
      NcdBlockIdentity,
      NcdInlineTagPlugin.configure({
        getAllTags: () => options?.allTags ?? [],
        onAddTagOption: options?.onAddTagOption,
        onTagAttached: options?.onTagAttached,
      }),
      HeadlessNcdTask,
    ],
    content,
  });
}

function triggerExtensionShortcut(
  editor: Editor,
  extensionName: string,
  key: 'Enter' | 'Backspace' | 'Tab',
): boolean {
  const ext = editor.extensionManager.extensions.find(
    (e) => e.name === extensionName,
  );
  const fn = ext?.config.addKeyboardShortcuts as
    | ((
        this: Record<string, unknown>,
      ) => Record<string, (props: { editor: Editor }) => boolean>)
    | undefined;
  const shortcuts = fn?.call({
    name: ext?.name,
    options: ext?.options,
    storage: ext?.storage,
    editor,
    type:
      extensionName === 'ncdTask' ? editor.schema.nodes.ncdTask : undefined,
    parent: undefined,
  });
  return Boolean(shortcuts?.[key]?.({ editor }));
}

function triggerKeyByPriority(
  editor: Editor,
  key: 'Enter' | 'Backspace' | 'Tab',
): boolean {
  // Run matching extensions in Tiptap priority order (highest priority first)
  const ordered = [...editor.extensionManager.extensions].sort(
    (a, b) => (b.config.priority ?? 100) - (a.config.priority ?? 100),
  );
  for (const ext of ordered) {
    if (ext.name !== 'ncdInlineTagPlugin' && ext.name !== 'ncdTask') continue;
    if (triggerExtensionShortcut(editor, ext.name, key)) {
      return true;
    }
  }
  return false;
}

describe('NcdTaskNode Enter / Backspace consistency with bullet lists', () => {
  it('creates a new unchecked task at the same indent when pressing Enter at the end of a task', () => {
    const editor = createHeadlessTaskEditor({
      type: 'doc',
      content: [
        {
          type: 'ncdTask',
          attrs: {
            blockId: 't_1',
            indent: 1,
            checked: true,
            blockMeta: { tags: ['urgent'], links: [] },
          },
          content: [{ type: 'text', text: 'Buy cedar' }],
        },
      ],
    });

    // Place cursor at the end of "Buy cedar"
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(triggerKeyByPriority(editor, 'Enter')).toBe(true);

    const json = editor.getJSON();
    expect(json.content).toHaveLength(2);
    expect(json.content?.[0]).toMatchObject({
      type: 'ncdTask',
      attrs: {
        blockId: 't_1',
        indent: 1,
        checked: true,
        blockMeta: { tags: ['urgent'], links: [] },
      },
    });
    expect(json.content?.[1]).toMatchObject({
      type: 'ncdTask',
      attrs: {
        blockId: null,
        indent: 1,
        checked: false,
        blockMeta: null,
      },
    });

    editor.destroy();
  });

  it('outdents an empty nested task on Enter, then cancels to a paragraph on the next Enter', () => {
    const editor = createHeadlessTaskEditor({
      type: 'doc',
      content: [
        {
          type: 'ncdTask',
          attrs: { blockId: null, indent: 1, checked: false, blockMeta: null },
        },
      ],
    });

    editor.commands.setTextSelection(1);
    expect(triggerKeyByPriority(editor, 'Enter')).toBe(true);
    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: 'ncdTask',
      attrs: { indent: 0 },
    });

    expect(triggerKeyByPriority(editor, 'Enter')).toBe(true);
    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: 'paragraph',
    });

    editor.destroy();
  });

  it('splits a task in the middle and preserves the original task metadata on the top row', () => {
    const editor = createHeadlessTaskEditor({
      type: 'doc',
      content: [
        {
          type: 'ncdTask',
          attrs: { blockId: 't_2', indent: 0, checked: false, blockMeta: null },
          content: [{ type: 'text', text: 'Hello world' }],
        },
      ],
    });

    // Cursor right after "Hello" (pos 1 + 5 = 6)
    editor.commands.setTextSelection(6);
    expect(triggerKeyByPriority(editor, 'Enter')).toBe(true);

    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(0).type.name).toBe('ncdTask');
    expect(editor.state.doc.child(0).attrs.blockId).toBe('t_2');
    expect(editor.state.doc.child(0).textContent).toBe('Hello');
    expect(editor.state.doc.child(1).type.name).toBe('ncdTask');
    expect(editor.state.doc.child(1).attrs.blockId).toBeNull();
    expect(editor.state.doc.child(1).textContent).toBe(' world');

    editor.destroy();
  });

  it('cancels an empty indent-0 task into a paragraph on Backspace', () => {
    const editor = createHeadlessTaskEditor({
      type: 'doc',
      content: [
        {
          type: 'ncdTask',
          attrs: { blockId: null, indent: 0, checked: false, blockMeta: null },
        },
      ],
    });

    editor.commands.setTextSelection(1);
    expect(triggerKeyByPriority(editor, 'Backspace')).toBe(true);
    expect(editor.getJSON().content?.[0]?.type).toBe('paragraph');

    editor.destroy();
  });
});

describe('NcdInlineTagPlugin (#tag + Tab in Folio mode)', () => {
  it('strips #tag on Tab in a fresh task, attaches blockMeta.tags, assigns blockId, and registers the tag', () => {
    const onAddTagOption = vi.fn();
    const onTagAttached = vi.fn();
    const editor = createHeadlessTaskEditor(
      {
        type: 'doc',
        content: [
          {
            type: 'ncdTask',
            attrs: { blockId: null, indent: 0, checked: false, blockMeta: null },
            content: [{ type: 'text', text: 'Order timber #shed' }],
          },
        ],
      },
      { onAddTagOption, onTagAttached },
    );

    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(triggerKeyByPriority(editor, 'Tab')).toBe(true);

    const node = editor.state.doc.child(0);
    expect(node.type.name).toBe('ncdTask');
    expect(node.textContent).toBe('Order timber');
    expect(node.attrs.indent).toBe(0);
    expect(typeof node.attrs.blockId).toBe('string');
    expect((node.attrs.blockId as string).length).toBeGreaterThan(0);
    expect(node.attrs.blockMeta).toMatchObject({ tags: ['shed'] });
    expect(onAddTagOption).toHaveBeenCalledWith('shed');
    expect(onTagAttached).toHaveBeenCalledWith('shed');

    editor.destroy();
  });

  it('autocompletes the top matching workspace tag when pressing Tab on a partial #query', () => {
    const onAddTagOption = vi.fn();
    const editor = createHeadlessTaskEditor(
      {
        type: 'doc',
        content: [
          {
            type: 'ncdTask',
            attrs: { blockId: 't_5', indent: 0, checked: false, blockMeta: null },
            content: [{ type: 'text', text: 'Buy hinges #sh' }],
          },
        ],
      },
      { allTags: ['shed', 'shop'], onAddTagOption },
    );

    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(triggerKeyByPriority(editor, 'Tab')).toBe(true);

    const node = editor.state.doc.child(0);
    expect(node.textContent).toBe('Buy hinges');
    expect(node.attrs.blockId).toBe('t_5');
    expect(node.attrs.blockMeta).toMatchObject({ tags: ['shed'] });
    expect(onAddTagOption).toHaveBeenCalledWith('shed');

    editor.destroy();
  });

  it('falls through to normal task indentation when pressing Tab without an active #tag query', () => {
    const editor = createHeadlessTaskEditor({
      type: 'doc',
      content: [
        {
          type: 'ncdTask',
          attrs: { blockId: 't_6', indent: 0, checked: false, blockMeta: null },
          content: [{ type: 'text', text: 'Regular task without tag' }],
        },
      ],
    });

    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(triggerKeyByPriority(editor, 'Tab')).toBe(true);

    const node = editor.state.doc.child(0);
    expect(node.attrs.indent).toBe(1);
    expect(node.textContent).toBe('Regular task without tag');

    editor.destroy();
  });

  it('attaches #tag on Tab inside a heading and ignores plain paragraphs', () => {
    const editor = createHeadlessTaskEditor({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2, blockId: 'h_1', blockMeta: null },
          content: [{ type: 'text', text: 'Build phase #planning' }],
        },
        {
          type: 'paragraph',
          attrs: { blockId: 'p_1', blockMeta: null },
          content: [{ type: 'text', text: 'Just notes #ignore' }],
        },
      ],
    });

    // End of heading: pos = 1 + "Build phase #planning".length = 22
    editor.commands.setTextSelection(22);
    expect(triggerKeyByPriority(editor, 'Tab')).toBe(true);
    expect(editor.state.doc.child(0).textContent).toBe('Build phase');
    expect(editor.state.doc.child(0).attrs.blockMeta).toMatchObject({
      tags: ['planning'],
    });

    // End of paragraph should not trigger inline tag attachment
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(triggerKeyByPriority(editor, 'Tab')).toBe(false);
    expect(editor.state.doc.child(1).textContent).toBe('Just notes #ignore');

    editor.destroy();
  });
});
