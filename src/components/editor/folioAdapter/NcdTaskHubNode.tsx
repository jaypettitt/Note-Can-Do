import { Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { createDefaultTaskHubConfig } from '../../../domain/taskEngine';
import type { TaskHubConfig } from '../../../types/doc';
import { EmbeddedTaskHub } from '../../EmbeddedTaskHub';
import { useNcdEditorContext } from './NcdEditorContext';

/**
 * Atomic Tiptap NodeView that embeds Note Can Do's live EmbeddedTaskHub
 * cleanly inside the Folio rich-text document flow.
 *
 * Uses `stopEvent: () => true` and `ignoreMutation: () => true` so ProseMirror
 * never intercepts clicks, focus, text selection, or keystrokes inside the
 * Task Hub's title input, filter controls, or task checkboxes, and routes title
 * and config updates directly through `updateAttributes` so typing never
 * triggers a full-document `setContent` remount.
 */
function NcdTaskHubView({ node, updateAttributes, deleteNode }: NodeViewProps) {
  const ctx = useNcdEditorContext();
  if (!ctx) return null;

  const blockId = (node.attrs.blockId as string | null) ?? '';
  const liveBlock = ctx.tab.blocks.find((b) => b.id === blockId);
  const title =
    (node.attrs.title as string | undefined) ?? liveBlock?.text ?? 'Task Hub';
  const hubConfig: TaskHubConfig =
    (node.attrs.hubConfig as TaskHubConfig | undefined) ??
    liveBlock?.hubConfig ??
    createDefaultTaskHubConfig();
  const effectiveBlock = {
    ...(liveBlock ?? {
      id: blockId || 'hub_temp',
      type: 'task-hub' as const,
      indent: 0,
    }),
    text: title,
    hubConfig,
  };

  return (
    <NodeViewWrapper
      as="div"
      data-type="ncd-task-hub"
      contentEditable={false}
      className="my-4"
    >
      <EmbeddedTaskHub
        hostTab={ctx.tab}
        block={effectiveBlock}
        allTabs={ctx.allTabs}
        allTags={ctx.allTags}
        allCollatedTasks={ctx.allCollatedTasks}
        onRenameHub={(nextTitle: string) => {
          updateAttributes({ title: nextTitle });
        }}
        onUpdateConfig={(patch) => {
          updateAttributes({ hubConfig: { ...hubConfig, ...patch } });
        }}
        onRemoveHub={() => {
          deleteNode();
        }}
        onToggleTask={ctx.onToggleTask}
        onTogglePinTask={ctx.onTogglePinTask}
        onOpenBlockMeta={ctx.onOpenBlockMeta}
        onJumpToTab={ctx.onJumpToTab}
        onJumpToBlock={ctx.onJumpToBlock}
      />
    </NodeViewWrapper>
  );
}

export const NcdTaskHubNode = Node.create({
  name: 'ncdTaskHub',
  group: 'block',
  atom: true,
  selectable: false,
  draggable: false,

  addAttributes() {
    return {
      blockId: {
        default: null,
      },
      title: {
        default: 'Task Hub',
      },
      hubConfig: {
        default: null,
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="ncd-task-hub"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'ncd-task-hub' }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(NcdTaskHubView, {
      stopEvent: () => true,
      ignoreMutation: () => true,
    });
  },
});
