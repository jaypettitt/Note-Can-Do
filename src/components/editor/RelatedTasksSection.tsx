import { ArrowUpRight, Check, ChevronDown, ChevronRight } from 'lucide-react';
import { resolveTabColor } from '../../domain/tabColors';
import { en } from '../../i18n/en';
import type { CollatedTask, DocTab } from '../../types/doc';
import { InlineRichText } from '../InlineRichText';

interface RelatedTasksSectionProps {
  hostTabId: string;
  allTabs: DocTab[];
  relatedTasks: CollatedTask[];
  expanded: boolean;
  onToggleExpanded: () => void;
  onToggleTask: (
    tabId: string,
    blockId: string,
    source?: 'inline' | 'hub',
  ) => void;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
}

export function RelatedTasksSection({
  hostTabId,
  allTabs,
  relatedTasks,
  expanded,
  onToggleExpanded,
  onToggleTask,
  onJumpToTab,
  onJumpToBlock,
}: RelatedTasksSectionProps) {
  if (relatedTasks.length === 0) return null;

  return (
    <section className="mt-6 pt-4 border-t border-[#F3F4F6]">
      <button
        type="button"
        onClick={onToggleExpanded}
        className="flex items-center gap-1.5 text-xs text-[#6B7280] hover:text-[#111827]"
      >
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
        <span>
          {en.editor.relatedHeading} ({relatedTasks.length})
        </span>
      </button>

      {expanded && (
        <ul className="mt-2.5 overflow-hidden divide-y divide-[#E5E7EB]/70 border border-[#E5E7EB] rounded-lg bg-[#FAFAFB]/70">
          {relatedTasks.map((task) => {
            const match = task.bridgedTabs.find((b) => b.tabId === hostTabId);
            const sourceColor = resolveTabColor(allTabs, task.tabId);
            return (
              <li
                key={`${task.tabId}-${task.blockId}`}
                style={
                  sourceColor
                    ? { backgroundColor: sourceColor.surfaceHex }
                    : undefined
                }
                className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm transition-colors"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={task.checked}
                    aria-label={`Toggle related task: ${task.text}`}
                    onClick={() =>
                      onToggleTask(task.tabId, task.blockId, 'hub')
                    }
                    className={`mt-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
                      task.checked
                        ? 'border-[#16A34A] bg-[#16A34A] text-white'
                        : 'border-[#9CA3AF] bg-[#FFFFFF] hover:border-[#1D4ED8]'
                    }`}
                  >
                    {task.checked && (
                      <Check className="h-3 w-3 stroke-[2.75]" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <div
                      className={
                        task.checked
                          ? 'text-[#6B7280] line-through'
                          : 'text-[#111827]'
                      }
                    >
                      <InlineRichText
                        text={task.text}
                        tabs={allTabs}
                        currentTabId={task.tabId}
                        onJumpToTab={onJumpToTab}
                        onJumpToBlock={onJumpToBlock}
                      />
                    </div>
                    <p
                      className={`mt-0.5 text-xs ${
                        sourceColor ? 'text-[#374151]' : 'text-[#6B7280]'
                      }`}
                    >
                      {task.tabTitle}
                      {match && match.sharedTags.length > 0
                        ? ` · via ${match.sharedTags.map((t) => `#${t}`).join(' ')}`
                        : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToBlock(task.tabId, task.blockId)}
                  className={`inline-flex items-center gap-1 text-xs hover:text-[#1D4ED8] whitespace-nowrap shrink-0 ${
                    sourceColor ? 'text-[#374151]' : 'text-[#6B7280]'
                  }`}
                >
                  <span>{en.hub.openInDoc}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
