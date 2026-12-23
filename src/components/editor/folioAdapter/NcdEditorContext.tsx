import { createContext, useContext } from 'react';
import type {
  CollatedTask,
  DocTab,
  TaskHubConfig,
} from '../../../types/doc';

export interface NcdEditorContextValue {
  tab: DocTab;
  allTabs: DocTab[];
  allTags: string[];
  allCollatedTasks: CollatedTask[];
  collatedByBlockId: Map<string, CollatedTask>;
  highlightedBlockId: string | null;
  onToggleTask: (
    tabId: string,
    blockId: string,
    source?: 'inline' | 'hub',
  ) => void;
  onTogglePinTask: (tabId: string, blockId: string) => void;
  onResetChecklist: (tabId: string, parentBlockId: string) => void;
  onOpenBlockMeta: (tabId: string, blockId: string) => void;
  onUpdateTaskHubConfig: (
    tabId: string,
    blockId: string,
    patch: Partial<TaskHubConfig>,
  ) => void;
  onRenameHub: (blockId: string, nextTitle: string) => void;
  onRemoveBlock: (blockId: string) => void;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
}

export const NcdEditorContext = createContext<NcdEditorContextValue | null>(
  null,
);

export function useNcdEditorContext(): NcdEditorContextValue | null {
  return useContext(NcdEditorContext);
}
