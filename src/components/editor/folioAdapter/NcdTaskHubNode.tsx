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
 */
function NcdTaskHubView({ node, deleteNode }: NodeViewProps) {
  const ctx = useNcdEditorContext();
  if (!ctx) return null;

  const blockId = (node.attrs.blockId as string | null) ?? '';
  const liveBlock = ctx.tab.blocks.find((b) => b.id === blockId);
  const title =
    liveBlock?.text ?? (node.attrs.title as string | undefined) ?? 'Task Hub';
  const hubConfig: TaskHubConfig =
    liveBlock?.hubConfig ??
    (node.attrs.hubConfig as TaskHubConfig | undefined) ??
    createDefaultTaskHubConfig();
  const effectiveBlock = liveBlock ?? {
    id: blockId || 'hub_temp',
    type: 'task-hub' as const,
    text: title,
    indent: 0,
    hubConfig,
  };

  return (
    <NodeViewWrapper
      as="div"
      data-type="ncd-task-hub"
      contentEditable={false}
      className="my-4 select-none"
    >
      <EmbeddedTaskHub
        hostTab={ctx.tab}
        block={effectiveBlock}
        allTabs={ctx.allTabs}
        allTags={ctx.allTags}
        allCollatedTasks={ctx.allCollatedTasks}
        onRenameHub={(nextTitle: string) => {
          if (blockId) ctx.onRenameHub(blockId, nextTitle);
        }}
        onUpdateConfig={(patch) => {
          if (blockId) ctx.onUpdateTaskHubConfig(ctx.tab.id, blockId, patch);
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
  selectable: true,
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
    return ReactNodeViewRenderer(NcdTaskHubView);
  },
});
