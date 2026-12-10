import type { ReactNode } from 'react';
import type { DropPosition } from '../../domain/taskEngine';
import type { CollatedTask, DocTab } from '../../types/doc';

export interface DocSidebarProps {
  tabs: DocTab[];
  collatedTasks: CollatedTask[];
  activeTabId: string | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectTab: (tabId: string) => void;
  onJumpToHeading: (tabId: string, blockId: string) => void;
  onAddTab: (parentId: string | null) => void;
  onRenameTab: (tabId: string, title: string) => void;
  onToggleCollapse: (tabId: string) => void;
  onOpenTabSettings: (tabId: string) => void;
  onDeleteTab: (tabId: string) => void;
  onArchiveTab: (tabId: string) => void;
  onRestoreTab: (tabId: string) => void;
  onReorderTabs: (
    draggedTabId: string,
    targetTabId: string,
    position: DropPosition,
  ) => void;
  onMoveBlockToTab: (
    sourceTabId: string,
    blockId: string,
    destTabId: string,
  ) => void;
  driveUserLabel?: string | null;
  onOpenSearch: () => void;
  onOpenDriveSync: () => void;
  onOpenPortability: () => void;
  onResetSample: () => void;
  onClearWorkspace: () => void;
  editorVariant?: EditorVariantId;
  onSelectEditorVariant?: (variant: EditorVariantId) => void;
}

export type EditorVariantId = 'blocks' | 'folio';

export const EDITOR_VARIANTS: readonly {
  id: EditorVariantId;
  label: string;
  description: string;
}[] = [
  {
    id: 'blocks',
    label: 'Blocks',
    description:
      'Original per-block Note Can Do editor with slash commands and inline preview.',
  },
  {
    id: 'folio',
    label: 'Folio',
    description:
      'Modular Tiptap/ProseMirror rich-text editor with cross-block selection, WYSIWYG formatting, and smart phrase dragging.',
  },
] as const;

export type SidebarVariantId = 'classic' | 'current';

export interface SidebarVariantMeta {
  id: SidebarVariantId;
  label: string;
  description: string;
}

export const SIDEBAR_VARIANTS: readonly SidebarVariantMeta[] = [
  {
    id: 'classic',
    label: 'Classic',
    description:
      'Arrow-only expand/collapse, flush left edge on colored notes, and Archive/Delete inside the scrolling list.',
  },
  {
    id: 'current',
    label: 'Current',
    description:
      'Click collapsed rows to expand, collapse active rows on click, double-click for Note Details drawer, subtle 0.5rem indent, and pinned Archive/Delete.',
  },
] as const;

export interface SidebarVariantProps extends DocSidebarProps {
  variantSwitcher: ReactNode;
}
