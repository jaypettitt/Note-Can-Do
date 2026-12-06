import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Link2,
  Pin,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import { resolveTabColor } from '../domain/tabColors';
import {
  ARCHIVE_TAB_ID,
  COMPLETED_TASKS_TAB_ID,
  createEmptyBlockMeta,
  createId,
  getHeadingLevel,
  getInheritedTagsForBlock,
  getTabAncestors,
} from '../domain/taskEngine';
import { en } from '../i18n/en';
import type {
  BlockMetadata,
  DocBlock,
  DocTab,
  InheritedTag,
  ReferenceLink,
  RepeatKind,
  TabMetadata,
} from '../types/doc';
import { TabColorSection } from './inspector/TabColorSection';
import { TagPickerSection } from './inspector/TagPickerSection';

export type InspectorTarget =
  | { kind: 'block'; tabId: string; blockId: string }
  | { kind: 'tab'; tabId: string };

interface MetadataInspectorProps {
  target: InspectorTarget | null;
  tabs: DocTab[];
  availableTags: string[];
  onClose: () => void;
  onRenameTab: (tabId: string, title: string) => void;
  onAddTagOption: (rawTag: string) => string;
  onRenameTag: (oldTag: string, newTag: string) => void;
  onDeleteTag: (tag: string) => void;
  onUpdateBlockMeta: (
    tabId: string,
    blockId: string,
    patch: Partial<BlockMetadata>,
  ) => void;
  onUpdateTabMeta: (tabId: string, patch: Partial<TabMetadata>) => void;
  onMoveTaskToTab: (
    sourceTabId: string,
    blockId: string,
    destTabId: string,
  ) => void;
  onJumpToTab: (tabId: string) => void;
}

export function MetadataInspector({
  target,
  tabs,
  availableTags,
  onClose,
  onRenameTab,
  onAddTagOption,
  onRenameTag,
  onDeleteTag,
  onUpdateBlockMeta,
  onUpdateTabMeta,
  onMoveTaskToTab,
  onJumpToTab,
}: MetadataInspectorProps) {
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTabId, setLinkTabId] = useState('');
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!target) return;
    setLinkLabel('');
    setLinkUrl('');
    setLinkTabId('');
  }, [target]);

  useEffect(() => {
    if (!target || target.kind !== 'tab') return;
    if (
      target.tabId === ARCHIVE_TAB_ID ||
      target.tabId === COMPLETED_TASKS_TAB_ID
    ) {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      const input = titleInputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  const activeTab = useMemo(
    () => (target ? tabs.find((t) => t.id === target.tabId) ?? null : null),
    [tabs, target],
  );

  const activeBlockIndex = useMemo(() => {
    if (!target || target.kind !== 'block' || !activeTab) return -1;
    return activeTab.blocks.findIndex((b) => b.id === target.blockId);
  }, [target, activeTab]);

  const activeBlock: DocBlock | null =
    activeTab && activeBlockIndex >= 0
      ? activeTab.blocks[activeBlockIndex]
      : null;

  const inheritedTags: InheritedTag[] = useMemo(() => {
    if (!target || !activeTab) return [];
    if (target.kind === 'block' && activeBlockIndex >= 0) {
      return getInheritedTagsForBlock(tabs, activeTab, activeBlockIndex);
    }
    const ancestors = getTabAncestors(tabs, activeTab.id).filter(
      (a) => a.id !== activeTab.id,
    );
    const list: InheritedTag[] = [];
    const seen = new Set<string>();
    for (const anc of ancestors) {
      for (const tag of anc.meta.tags) {
        if (!seen.has(tag)) {
          seen.add(tag);
          list.push({
            tag,
            source: 'tab',
            sourceLabel: anc.title || en.editor.untitledTab,
          });
        }
      }
    }
    return list;
  }, [tabs, activeTab, target, activeBlockIndex]);

  const isTab = target?.kind === 'tab';
  const blockMeta: BlockMetadata =
    !isTab && activeBlock?.meta ? activeBlock.meta : createEmptyBlockMeta();

  const directTags = useMemo(
    () =>
      !target || !activeTab
        ? []
        : isTab
          ? activeTab.meta.tags
          : activeBlock?.meta?.tags ?? [],
    [target, activeTab, isTab, activeBlock],
  );

  if (!target || !activeTab) return null;
  if (target.kind === 'block' && !activeBlock) return null;

  const isHeading = !isTab && getHeadingLevel(activeBlock!.type) !== null;
  const isTask = !isTab && activeBlock!.type === 'task';
  const tabMeta: TabMetadata = activeTab.meta;
  const selectedLinks = isTab ? tabMeta.links : blockMeta.links;
  const resolvedTabColor = isTab ? resolveTabColor(tabs, activeTab.id) : null;
  const parentResolvedColor =
    isTab && activeTab.parentId
      ? resolveTabColor(tabs, activeTab.parentId)
      : null;

  const resetKey =
    target.kind === 'tab'
      ? `tab:${target.tabId}`
      : `block:${target.tabId}:${target.blockId}`;

  const headerKicker = isTab
    ? en.meta.tabDetailsTitle
    : isHeading
      ? en.meta.headingDetailsTitle
      : en.meta.taskDetailsTitle;

  const headerTitle = isTab
    ? activeTab.title || en.editor.untitledTab
    : activeBlock!.text ||
      (isHeading ? en.editor.headingPlaceholder : en.editor.taskPlaceholder);

  const tagsHint = isTab
    ? en.meta.tabTagsHint
    : isHeading
      ? en.meta.headingTagsHint
      : en.meta.taskTagsHint;

  const toggleTag = (tag: string) => {
    const next = directTags.includes(tag)
      ? directTags.filter((t) => t !== tag)
      : [...directTags, tag];
    if (isTab) {
      onUpdateTabMeta(activeTab.id, { tags: next });
    } else {
      onUpdateBlockMeta(activeTab.id, activeBlock!.id, { tags: next });
    }
  };

  const inheritedNonDirect = inheritedTags.filter(
    (item) => !directTags.includes(item.tag),
  );

  const handleRepeatKindChange = (kind: string) => {
    if (!isTask) return;
    if (!kind) {
      onUpdateBlockMeta(activeTab.id, activeBlock!.id, {
        repeat: undefined,
        nextEligibleDate: undefined,
      });
      return;
    }
    const repeatKind = kind as RepeatKind;
    onUpdateBlockMeta(activeTab.id, activeBlock!.id, {
      repeat: {
        kind: repeatKind,
        intervalDays:
          repeatKind === 'every_n_days'
            ? blockMeta.repeat?.intervalDays || 3
            : undefined,
      },
    });
  };

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedUrl = linkUrl.trim();
    const linkedTab = linkTabId ? tabs.find((t) => t.id === linkTabId) : null;
    if (!cleanedUrl && !linkedTab) return;

    const item: ReferenceLink = {
      id: createId('lnk'),
      label:
        linkLabel.trim() ||
        (linkedTab ? linkedTab.title || en.editor.untitledTab : cleanedUrl),
      url: cleanedUrl
        ? /^https?:\/\//i.test(cleanedUrl)
          ? cleanedUrl
          : `https://${cleanedUrl}`
        : undefined,
      targetTabId: linkedTab?.id,
    };

    const next = [...selectedLinks, item];
    if (isTab) {
      onUpdateTabMeta(activeTab.id, { links: next });
    } else {
      onUpdateBlockMeta(activeTab.id, activeBlock!.id, { links: next });
    }
    setLinkLabel('');
    setLinkUrl('');
    setLinkTabId('');
  };

  const removeLink = (linkId: string) => {
    const next = selectedLinks.filter((l) => l.id !== linkId);
    if (isTab) {
      onUpdateTabMeta(activeTab.id, { links: next });
    } else {
      onUpdateBlockMeta(activeTab.id, activeBlock!.id, { links: next });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111827]/25"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspector-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-md flex-col bg-[#FFFFFF] border-l border-[#E5E7EB] shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] px-6 py-4">
          <div className="flex-1 min-w-0">
            <div
              id="inspector-heading"
              className="text-xs font-medium text-[#6B7280]"
            >
              {headerKicker}
            </div>
            {isTab &&
            activeTab.id !== ARCHIVE_TAB_ID &&
            activeTab.id !== COMPLETED_TASKS_TAB_ID ? (
              <input
                ref={titleInputRef}
                type="text"
                value={activeTab.title}
                onChange={(e) => onRenameTab(activeTab.id, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                placeholder={en.editor.titlePlaceholder}
                aria-label="Note title"
                className="mt-1 -mx-2 w-[calc(100%+1rem)] rounded-md border border-transparent bg-transparent px-2 py-0.5 text-base font-semibold text-[#111827] placeholder:text-[#9CA3AF] hover:border-[#E5E7EB] hover:bg-[#FAFAFB] focus:border-[#1D4ED8] focus:bg-[#FFFFFF] focus:outline-none transition-colors"
              />
            ) : (
              <h2 className="mt-0.5 text-base font-semibold text-[#111827] truncate">
                {headerTitle}
              </h2>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={en.meta.close}
            className="flex h-9 w-9 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {isTab && (
            <TabColorSection
              ownColor={tabMeta.color}
              resolvedColor={resolvedTabColor}
              hasParentColor={Boolean(parentResolvedColor)}
              onChangeColor={(nextColor) =>
                onUpdateTabMeta(activeTab.id, { color: nextColor })
              }
            />
          )}

          {/* Quick Pin toggle for Tasks */}
          {isTask && (
            <div className="flex items-center justify-between gap-3 rounded-md border border-[#E5E7EB] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#111827]">
                  Pin to top of Task Hubs
                </div>
                <div className="text-xs text-[#6B7280]">
                  Keeps this task at the top of any embedded Task Hub that
                  includes it.
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateBlockMeta(activeTab.id, activeBlock!.id, {
                    pinned: !blockMeta.pinned,
                  })
                }
                aria-pressed={Boolean(blockMeta.pinned)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  blockMeta.pinned
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#D1D5DB] bg-[#FFFFFF] text-[#374151] hover:bg-[#F9FAFB]'
                }`}
              >
                <Pin className="h-3.5 w-3.5" />
                <span>{blockMeta.pinned ? 'Pinned' : 'Pin'}</span>
              </button>
            </div>
          )}

          <TagPickerSection
            resetKey={resetKey}
            tabs={tabs}
            availableTags={availableTags}
            directTags={directTags}
            inheritedNonDirect={inheritedNonDirect}
            tagsHint={tagsHint}
            onToggleTag={toggleTag}
            onAddTagOption={onAddTagOption}
            onRenameTag={onRenameTag}
            onDeleteTag={onDeleteTag}
          />

          {/* Lightweight Repeat Cadence (Tasks only) */}
          {isTask && (
            <section className="space-y-2.5 border-t border-[#E5E7EB] pt-5">
              <div className="flex items-center gap-1.5">
                <Repeat className="h-3.5 w-3.5 text-[#6B7280]" />
                <label
                  htmlFor="task-repeat-select"
                  className="text-sm font-semibold text-[#111827]"
                >
                  {en.meta.repeatHeading}
                </label>
              </div>
              <div className="flex items-center gap-2">
                <select
                  id="task-repeat-select"
                  value={blockMeta.repeat?.kind ?? ''}
                  onChange={(e) => handleRepeatKindChange(e.target.value)}
                  className="flex-1 rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#111827] focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">{en.meta.repeatNone}</option>
                  <option value="daily">{en.meta.repeatDaily}</option>
                  <option value="weekly">{en.meta.repeatWeekly}</option>
                  <option value="monthly">{en.meta.repeatMonthly}</option>
                  <option value="every_n_days">
                    {en.meta.repeatEveryNDays}
                  </option>
                </select>

                {blockMeta.repeat?.kind === 'every_n_days' && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#374151] shrink-0">
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={blockMeta.repeat.intervalDays ?? 3}
                      onChange={(e) =>
                        onUpdateBlockMeta(activeTab.id, activeBlock!.id, {
                          repeat: {
                            kind: 'every_n_days',
                            intervalDays: Math.max(
                              1,
                              Number(e.target.value) || 1,
                            ),
                          },
                        })
                      }
                      className="w-16 rounded-md border border-[#D1D5DB] px-2 py-1.5 font-mono text-xs tabular-nums text-[#111827] focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <span>days</span>
                  </label>
                )}
              </div>
              {blockMeta.repeat && (
                <p className="text-xs text-[#6B7280]">
                  When ticked off, this task quietly tucks away and re-opens
                  automatically on its next cycle.
                </p>
              )}
            </section>
          )}

          {/* Optional Due Date (Tasks only) */}
          {isTask && (
            <section className="space-y-2 border-t border-[#E5E7EB] pt-5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="task-due-date"
                  className="text-sm font-semibold text-[#111827]"
                >
                  {en.meta.optionalDateHeading}
                </label>
                {blockMeta.dueDate && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateBlockMeta(activeTab.id, activeBlock!.id, {
                        dueDate: undefined,
                      })
                    }
                    className="text-xs text-[#6B7280] hover:text-[#DC2626]"
                  >
                    Clear date
                  </button>
                )}
              </div>
              <input
                id="task-due-date"
                type="date"
                value={blockMeta.dueDate ?? ''}
                onChange={(e) =>
                  onUpdateBlockMeta(activeTab.id, activeBlock!.id, {
                    dueDate: e.target.value || undefined,
                  })
                }
                className="w-full rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs tabular-nums text-[#111827] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
              />
            </section>
          )}

          {/* Move Task to Another Tab */}
          {isTask && tabs.length > 1 && (
            <section className="space-y-2 border-t border-[#E5E7EB] pt-5">
              <label
                htmlFor="move-task-tab"
                className="block text-sm font-semibold text-[#111827]"
              >
                {en.meta.moveTabHeading}
              </label>
              <select
                id="move-task-tab"
                value={activeTab.id}
                onChange={(e) => {
                  const destId = e.target.value;
                  if (destId && destId !== activeTab.id) {
                    onMoveTaskToTab(activeTab.id, activeBlock!.id, destId);
                    onClose();
                  }
                }}
                className="w-full rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#374151] focus:border-[#1D4ED8] focus:outline-none"
              >
                {tabs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.parentId ? '↳ ' : ''}
                    {t.title || en.editor.untitledTab}
                    {t.id === activeTab.id ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </section>
          )}

          {/* Reference Links (Tab or Task) */}
          {!isHeading && (
            <section className="space-y-3 border-t border-[#E5E7EB] pt-5">
              <h3 className="text-sm font-semibold text-[#111827]">
                {en.meta.linksHeading}
              </h3>

              {selectedLinks.length > 0 && (
                <ul className="divide-y divide-[#F3F4F6] border border-[#E5E7EB] rounded-md">
                  {selectedLinks.map((lnk) => (
                    <li
                      key={lnk.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      {lnk.targetTabId ? (
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToTab(lnk.targetTabId!);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1.5 text-[#1D4ED8] hover:underline truncate text-left"
                        >
                          <Link2 className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{lnk.label}</span>
                        </button>
                      ) : (
                        <a
                          href={lnk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-[#1D4ED8] hover:underline truncate"
                        >
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{lnk.label}</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => removeLink(lnk.id)}
                        aria-label={`Remove link ${lnk.label}`}
                        className="p-1 text-[#9CA3AF] hover:text-[#DC2626] shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={handleAddLink} className="space-y-2">
                <input
                  type="text"
                  value={linkLabel}
                  onChange={(e) => setLinkLabel(e.target.value)}
                  placeholder={en.meta.linkLabelPlaceholder}
                  className="w-full rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
                />
                <input
                  type="text"
                  value={linkUrl}
                  onChange={(e) => {
                    setLinkUrl(e.target.value);
                    if (e.target.value) setLinkTabId('');
                  }}
                  placeholder={en.meta.linkUrlPlaceholder}
                  className="w-full rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
                />
                <div className="flex gap-2">
                  <select
                    aria-label={en.meta.linkToTabLabel}
                    value={linkTabId}
                    onChange={(e) => {
                      setLinkTabId(e.target.value);
                      if (e.target.value) setLinkUrl('');
                    }}
                    className="flex-1 rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#374151] focus:border-[#1D4ED8] focus:outline-none"
                  >
                    <option value="">{en.meta.linkToTabLabel}...</option>
                    {tabs
                      .filter((t) => t.id !== activeTab.id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title || en.editor.untitledTab}
                        </option>
                      ))}
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB] whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{en.meta.addButton}</span>
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>

        <div className="border-t border-[#E5E7EB] px-6 py-3 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap"
          >
            {en.meta.close}
          </button>
        </div>
      </div>
    </div>
  );
}
