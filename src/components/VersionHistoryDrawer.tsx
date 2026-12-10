import React, { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  CheckSquare,
  History,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import { reconstructTabVersions } from '../domain/taskEngine';
import { formatLocaleDateTime } from '../i18n/en';
import type { DocBlock, DocTab } from '../types/doc';

interface VersionHistoryDrawerProps {
  tab: DocTab | null;
  onSaveCheckpoint: (tabId: string, label?: string) => void;
  onRestoreVersion: (tabId: string, versionId: string) => void;
  onClose: () => void;
}

function PreviewBlock({ block }: { block: DocBlock }) {
  const indentPx = Math.min(4, Math.max(0, block.indent)) * 18;

  if (block.type === 'divider') {
    return <hr className="my-2 border-slate-200" />;
  }

  if (block.type === 'image-gallery') {
    const count = block.images?.length ?? 0;
    return (
      <div className="my-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
        Image collage ({count} {count === 1 ? 'image' : 'images'})
      </div>
    );
  }

  if (block.type === 'task-hub') {
    return (
      <div className="my-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
        Embedded Task Hub: {block.text || 'Task Hub'}
      </div>
    );
  }

  if (block.type === 'heading1') {
    return (
      <h2 className="mt-3 mb-1 text-base font-semibold text-slate-900">
        {block.text || 'Untitled heading'}
      </h2>
    );
  }

  if (block.type === 'heading2') {
    return (
      <h3 className="mt-2.5 mb-1 text-sm font-semibold text-slate-800">
        {block.text || 'Untitled heading'}
      </h3>
    );
  }

  if (block.type === 'heading3') {
    return (
      <h4 className="mt-2 mb-0.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
        {block.text || 'Untitled heading'}
      </h4>
    );
  }

  if (block.type === 'task') {
    return (
      <div
        className="flex items-start gap-2 py-0.5 text-sm"
        style={{ paddingLeft: indentPx }}
      >
        {block.checked ? (
          <CheckSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
        ) : (
          <Square className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
        )}
        <span
          className={
            block.checked ? 'text-slate-400 line-through' : 'text-slate-800'
          }
        >
          {block.text || <span className="text-slate-300">Empty task</span>}
        </span>
      </div>
    );
  }

  if (block.type === 'bullet' || block.type === 'numbered') {
    return (
      <div
        className="flex items-start gap-2 py-0.5 text-sm text-slate-700"
        style={{ paddingLeft: indentPx }}
      >
        <span className="text-slate-400 select-none">
          {block.type === 'bullet' ? '•' : '1.'}
        </span>
        <span>{block.text}</span>
      </div>
    );
  }

  if (block.type === 'quote') {
    return (
      <blockquote className="my-1 border-l-2 border-slate-200 pl-3 text-sm italic text-slate-600">
        {block.text}
      </blockquote>
    );
  }

  if (block.type === 'code') {
    return (
      <pre className="my-1.5 overflow-x-auto rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
        {block.text}
      </pre>
    );
  }

  if (!block.text.trim()) {
    return <div className="h-3" />;
  }

  return <p className="py-0.5 text-sm leading-relaxed text-slate-700">{block.text}</p>;
}

export const VersionHistoryDrawer: React.FC<VersionHistoryDrawerProps> = ({
  tab,
  onSaveCheckpoint,
  onRestoreVersion,
  onClose,
}) => {
  const [selectedId, setSelectedId] = useState<'current' | string>('current');
  const [checkpointLabel, setCheckpointLabel] = useState('');

  const versions = useMemo(
    () => (tab ? reconstructTabVersions(tab) : []),
    [tab],
  );

  useEffect(() => {
    if (!tab) return;
    setSelectedId(versions.length > 0 ? versions[0].entry.id : 'current');
  }, [tab?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tab) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, onClose]);

  if (!tab) return null;

  const selectedVersion =
    selectedId === 'current'
      ? null
      : versions.find((v) => v.entry.id === selectedId) ?? null;

  const previewTitle = selectedVersion ? selectedVersion.title : tab.title;
  const previewBlocks = selectedVersion ? selectedVersion.blocks : tab.blocks;

  const handleSaveCheckpoint = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveCheckpoint(tab.id, checkpointLabel);
    setCheckpointLabel('');
    setSelectedId('current');
  };

  const handleRestore = () => {
    if (!selectedVersion) return;
    onRestoreVersion(tab.id, selectedVersion.entry.id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/20"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Note version history"
        className="flex h-full w-full max-w-3xl flex-col border-l border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-slate-500 shrink-0" />
              <h2 className="truncate text-sm font-semibold text-slate-900">
                Version History · {tab.title || 'Untitled'}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Stored compactly inside this note as reverse deltas — works offline, in JSON backups, Drive, and Cloud Sync.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close version history"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Manual checkpoint bar */}
        <form
          onSubmit={handleSaveCheckpoint}
          className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5"
        >
          <input
            type="text"
            value={checkpointLabel}
            onChange={(e) => setCheckpointLabel(e.target.value)}
            placeholder="Optional checkpoint label (e.g. Before sprint review)..."
            maxLength={120}
            className="min-w-[200px] flex-1 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-slate-500" />
            Save checkpoint
          </button>
        </form>

        {/* Split timeline + read-only preview */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Left timeline */}
          <div className="w-full shrink-0 overflow-y-auto border-b border-slate-200 sm:w-64 sm:border-b-0 sm:border-r">
            <div className="p-2 space-y-0.5">
              <button
                type="button"
                onClick={() => setSelectedId('current')}
                className={`w-full rounded px-3 py-2 text-left transition-colors ${
                  selectedId === 'current'
                    ? 'bg-slate-100 text-slate-900'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Current version</span>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    Live
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {tab.blocks.length}{' '}
                  {tab.blocks.length === 1 ? 'block' : 'blocks'}
                </p>
              </button>

              {versions.length === 0 ? (
                <div className="px-3 py-6 text-xs text-slate-400 leading-relaxed">
                  No saved revisions yet. Revisions are captured automatically as you edit over time, before archiving tasks or resetting checklists, or whenever you click Save checkpoint.
                </div>
              ) : (
                versions.map((ver) => {
                  const isActive = selectedId === ver.entry.id;
                  return (
                    <button
                      key={ver.entry.id}
                      type="button"
                      onClick={() => setSelectedId(ver.entry.id)}
                      className={`w-full rounded px-3 py-2 text-left transition-colors ${
                        isActive
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium font-mono tabular-nums text-slate-800">
                          {formatLocaleDateTime(ver.entry.timestamp)}
                        </span>
                        {ver.entry.manual && (
                          <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                            Saved
                          </span>
                        )}
                      </div>
                      {ver.entry.label && (
                        <p className="mt-0.5 truncate text-xs text-slate-600">
                          {ver.entry.label}
                        </p>
                      )}
                      <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                        {ver.blocks.length}{' '}
                        {ver.blocks.length === 1 ? 'block' : 'blocks'}
                        {ver.changedBlockCount > 0 && (
                          <>
                            {' · '}
                            {ver.changedBlockCount}{' '}
                            {ver.changedBlockCount === 1 ? 'change' : 'changes'}
                          </>
                        )}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right read-only preview */}
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-2.5">
              <div className="text-xs text-slate-500">
                {selectedVersion ? (
                  <span>
                    Previewing revision from{' '}
                    <span className="font-mono text-slate-700 tabular-nums">
                      {formatLocaleDateTime(selectedVersion.entry.timestamp)}
                    </span>
                  </span>
                ) : (
                  <span>Viewing live note</span>
                )}
              </div>
              {selectedVersion && (
                <button
                  type="button"
                  onClick={handleRestore}
                  className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore this version
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              <h1 className="mb-3 text-xl font-semibold tracking-tight text-slate-900">
                {previewTitle || 'Untitled'}
              </h1>
              <div className="space-y-0.5">
                {previewBlocks.map((blk) => (
                  <PreviewBlock key={blk.id} block={blk} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
