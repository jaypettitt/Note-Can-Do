/**
 * Centralized UI copy dictionary (English).
 * Keeping strings out of components allows straightforward localization later.
 */
export const en = {
  app: {
    workingName: 'Note Can Do',
    skipToContent: 'Skip to main content',
  },
  nav: {
    documentsHeading: 'Notes',
    newTab: 'New Note',
    newSubTab: 'Add Sub-note',
    tabSettings: 'Note Colour & Tags',
    deleteTab: 'Move to Trash',
    outlineHeading: 'Outline',
    importExport: 'Export & Import',
    resetSample: 'Load Example Data',
    clearWorkspace: 'Start Blank',
    openMenu: 'Open sidebar',
    closeMenu: 'Close sidebar',
  },
  hub: {
    insertButton: 'Insert Task Hub',
    defaultTitle: 'Task Hub',
    scopeBranch: 'This note & sub-notes',
    scopeChildren: 'Sub-notes only',
    scopeWorkspace: 'Whole workspace',
    includeBridged: 'Include bridged tasks from other notes',
    peripheryOnly: 'Actionable leaves only',
    showCompleted: 'Show completed',
    onlyDueDates: 'With date only',
    filterButton: 'Filter',
    searchPlaceholder: 'Search tasks or #tags...',
    tagFilterPlaceholder: 'Filter by #tag...',
    sortSalience: 'Weighted salience',
    sortTagCount: 'Most tags',
    sortTabOrder: 'Note order',
    emptyTitle: 'No matching tasks here',
    emptyDescription:
      'Add tasks using [] in this note or its sub-notes, or widen the hub filter.',
    openInDoc: 'Open',
    editMeta: 'Tags',
    pinToTop: 'Pin to top',
    unpin: 'Unpin',
    removeHub: 'Remove Task Hub section',
    bridgesTabs: (count: number) => `Bridges ${count + 1} notes`,
    subtasksProgress: (done: number, total: number) => `${done}/${total}`,
  },
  editor: {
    untitledTab: 'Untitled',
    titlePlaceholder: 'Note title...',
    addTaskBlock: 'Task',
    addHeading: 'Heading',
    addTaskHub: 'Task Hub',
    addParagraph: 'Line',
    emptyBlockPlaceholder:
      'Write notes, type [] for a task, [[ to link, or / to insert...',
    headingPlaceholder: 'Heading...',
    taskPlaceholder: 'Task...',
    bulletPlaceholder: 'List item...',
    quotePlaceholder: 'Quote...',
    codePlaceholder: 'Code snippet... (Ctrl/Cmd+Enter to exit)',
    tabTagsEmpty: 'Add tags',
    relatedHeading: 'Bridged tasks from other notes',
    exportMarkdown: 'Export .md',
    resetChecklist: 'Reset',
  },
  meta: {
    taskDetailsTitle: 'Task Details',
    headingDetailsTitle: 'Heading Tags',
    tabDetailsTitle: 'Note Colour, Tags & Links',
    colorHeading: 'Note Colour',
    colorInheritHint:
      'Sub-notes automatically inherit lighter shades of this colour unless given their own.',
    colorClear: 'None',
    colorResetToInherit: 'Inherit parent',
    colorCustom: 'Custom',
    tagsHeading: 'Tags',
    taskTagsHint:
      'Direct tags carry higher salience. Matching another note’s tag automatically bridges both notes.',
    headingTagsHint:
      'Tasks below this heading inherit these tags until the next heading of equal or higher level.',
    tabTagsHint:
      'Every task in this note and its sub-notes inherits these tags automatically.',
    filterOrAddTagPlaceholder: 'Find or create a tag...',
    addButton: 'Add',
    inheritedHeading: 'Inherited automatically',
    repeatHeading: 'Repeat',
    repeatNone: 'Does not repeat',
    repeatDaily: 'Daily',
    repeatWeekly: 'Weekly',
    repeatMonthly: 'Monthly',
    repeatEveryNDays: 'Every N days',
    moveTabHeading: 'Move to Another Note',
    linksHeading: 'Reference Links',
    linkLabelPlaceholder: 'Label (e.g. Supplier price list)',
    linkUrlPlaceholder: 'https://... or pick a note below',
    linkToTabLabel: 'Or link to another note',
    optionalDateHeading: 'Due Date',
    close: 'Done',
  },
  portability: {
    title: 'Portable Data — Open Standards',
    subtitle:
      'Your notes and tasks are stored locally in your browser via a swappable storage adapter, and export cleanly to Markdown with YAML frontmatter or lossless JSON.',
    exportMdButton: 'Download Full Workspace (.md)',
    exportJsonButton: 'Download Backup (.json)',
    importMdHeading: 'Import Markdown (.md) as a new note',
    importJsonHeading: 'Restore JSON backup',
    importSuccess: 'Imported successfully.',
    importError: 'Could not read that file. Please check the format and try again.',
  },
} as const;

export function formatLocaleDate(isoDate?: string): string {
  if (!isoDate) return '';
  const parsed = new Date(
    isoDate.includes('T') ? isoDate : `${isoDate}T00:00:00`,
  );
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

export function formatLocaleDateTime(isoDate?: string): string {
  if (!isoDate) return '';
  const parsed = new Date(
    isoDate.includes('T') ? isoDate : `${isoDate}T00:00:00`,
  );
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function isDateOverdue(isoDate?: string, checked?: boolean): boolean {
  if (!isoDate || checked) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${isoDate}T00:00:00`);
  return !Number.isNaN(due.getTime()) && due < today;
}

export function isDateDueSoon(
  isoDate?: string,
  checked?: boolean,
  withinDays = 2,
): boolean {
  if (!isoDate || checked) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(due.getTime()) || due < today) return false;
  const diffDays = (due.getTime() - today.getTime()) / (24 * 60 * 60 * 1000);
  return diffDays <= withinDays;
}

export function formatRepeatLabel(repeat?: {
  kind: string;
  intervalDays?: number;
}): string {
  if (!repeat) return '';
  switch (repeat.kind) {
    case 'daily':
      return 'Daily';
    case 'weekly':
      return 'Weekly';
    case 'monthly':
      return 'Monthly';
    case 'every_n_days':
      return `Every ${repeat.intervalDays || 3}d`;
    default:
      return '';
  }
}
