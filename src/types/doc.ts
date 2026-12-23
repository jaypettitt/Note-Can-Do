export type BlockType =
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'paragraph'
  | 'bullet'
  | 'numbered'
  | 'quote'
  | 'code'
  | 'divider'
  | 'task'
  | 'task-hub'
  | 'image-gallery';

export interface DocGalleryImage {
  id: string;
  src: string;
  alt: string;
  caption?: string;
  aspectRatio: number;
}

export type OrderedListStyle =
  | 'decimal'
  | 'lower-alpha'
  | 'paren-lower-alpha'
  | 'lower-roman'
  | 'upper-alpha'
  | 'legal';

export type TaskSortMode = 'salience' | 'tag-count' | 'tab-order';

export type TaskHubScope = 'branch' | 'children' | 'workspace';

export interface TaskHubConfig {
  /** Which notes this embedded hub compiles: this note + sub-notes, sub-notes only, or whole workspace */
  scope: TaskHubScope;
  /** Also pull tasks from other notes bridged via this note's tags */
  includeBridged: boolean;
  /** Show only actionable periphery leaf tasks by default */
  peripheryOnly: boolean;
  /** Optional tag filters */
  tags: string[];
  tagMatchMode: 'any' | 'all';
  includeCompleted: boolean;
  onlyWithDueDate: boolean;
  sortMode: TaskSortMode;
  /** Max rows shown before "Show all" toggle */
  limit: number;
}

export interface ReferenceLink {
  id: string;
  label: string;
  url?: string;
  targetTabId?: string;
}

export type RepeatKind = 'daily' | 'weekly' | 'monthly' | 'every_n_days';

export interface RepeatRule {
  kind: RepeatKind;
  /** Used when kind === 'every_n_days' */
  intervalDays?: number;
}

export interface BlockMetadata {
  /** Unified user-defined tags attached directly to this heading or task */
  tags: string[];
  /** Optional YYYY-MM-DD deadline (used on tasks) */
  dueDate?: string;
  /** Pin this task to the top of Task Hubs */
  pinned?: boolean;
  /** Lightweight cadence repeat rule */
  repeat?: RepeatRule;
  /** YYYY-MM-DD date when a completed repeating task automatically re-opens */
  nextEligibleDate?: string;
  /** Attached external URLs or internal note references */
  links: ReferenceLink[];
  /** ISO timestamp when this task or archive section was archived */
  archivedAt?: string;
  /** Original note ID when moved into Archive -> Completed Tasks */
  archivedFromTabId?: string;
  /** Original note title at the time it was archived */
  archivedFromTabTitle?: string;
}

export interface DocBlock {
  id: string;
  type: BlockType;
  text: string;
  /** Nesting level 0..4 (used for nested tasks and bullets) */
  indent: number;
  checked?: boolean;
  meta?: BlockMetadata;
  /** Configuration used when type === 'task-hub' */
  hubConfig?: TaskHubConfig;
  /** Justified image gallery payload used when type === 'image-gallery' */
  images?: DocGalleryImage[];
  /** Optional shared collage caption when type === 'image-gallery' */
  galleryCaption?: string;
  /** Numbering style used when type === 'numbered' (omitted for default decimal) */
  listStyle?: OrderedListStyle;
  /** Custom starting number (> 1) on the first item of a numbered list */
  listStart?: number;
}

/**
 * Compact reverse-delta checkpoint stored directly inside note metadata.
 * Stepping backward from the current note through these deltas reconstructs
 * any prior version losslessly without requiring any server-side history service.
 */
export interface TabVersionEntry {
  id: string;
  /** ISO datetime when this checkpoint was recorded */
  timestamp: string;
  /** Optional human label (e.g., "Before archiving 4 tasks" or user-named checkpoint) */
  label?: string;
  /** True when explicitly saved by the user (preserved preferentially when trimming) */
  manual?: boolean;
  /** Previous title if it differed from the newer version's title */
  prevTitle?: string;
  /** Exact ordered list of block IDs in the previous version */
  prevOrder: string[];
  /** Previous full block payloads only for blocks that changed or were removed */
  prevBlocks: Record<string, DocBlock>;
}

export interface TabMetadata {
  /** Unified tags attached to this note (automatically cascade to blocks & sub-notes) */
  tags: string[];
  /** Optional 6-digit hex colour for this note (sub-notes inherit lighter shades unless overridden) */
  color?: string;
  links: ReferenceLink[];
  /** ISO timestamp when this note was moved into Archive */
  archivedAt?: string;
  /** Original parent note ID saved when archiving so Restore returns it to its original parent */
  archivedFromParentId?: string | null;
  /** Human-readable parent path at the time of archiving (e.g., "Home → Projects") */
  archivedFromPath?: string;
  /** Newest-first reverse-delta checkpoints for server-free version history */
  history?: TabVersionEntry[];
}

export interface DocTab {
  id: string;
  parentId: string | null;
  title: string;
  order: number;
  collapsed?: boolean;
  /** Marks the primary root document (e.g. Home) for visual hierarchy in the sidebar */
  isRootDoc?: boolean;
  /** Legacy flag preserved for backwards compatibility with earlier saved backups */
  isQuickTab?: boolean;
  meta: TabMetadata;
  blocks: DocBlock[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceData {
  version: 2;
  tabs: DocTab[];
  /** User's known tag vocabulary (auto-grows whenever any new tag is added) */
  tags: string[];
}

export interface InheritedTag {
  tag: string;
  source: 'tab' | 'heading' | 'parent-task';
  sourceLabel: string;
}

export interface BridgedTabSummary {
  tabId: string;
  tabTitle: string;
  sharedTags: string[];
}

export interface CollatedTask {
  blockId: string;
  tabId: string;
  tabTitle: string;
  tabPath: string[];
  isFromQuickTab: boolean;
  headingContext: string | null;
  parentTaskChain: string[];
  text: string;
  /** Effective completion state (respects recurring wake-up date) */
  checked: boolean;
  indent: number;
  isLeaf: boolean;
  /** True when the task has no remaining open (unchecked) subtasks and is actionable now */
  isActionable: boolean;
  childDone: number;
  childTotal: number;
  pinned: boolean;
  repeat?: RepeatRule;
  nextEligibleDate?: string;
  /** True when a repeating task was completed and is quietly sleeping until nextEligibleDate */
  isSleepingRepeat: boolean;
  /** Tags placed directly on this task */
  directTags: string[];
  /** Tags inherited from parent notes, enclosing headings, or parent tasks */
  inheritedTags: InheritedTag[];
  /** Deduplicated union of direct + inherited tags */
  effectiveTags: string[];
  /** Other notes in the workspace whose own tags overlap with this task's tags */
  bridgedTabs: BridgedTabSummary[];
  /** Transparent weighted salience used for default ranking */
  salienceWeight: number;
  dueDate?: string;
  links: ReferenceLink[];
}
