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
}
