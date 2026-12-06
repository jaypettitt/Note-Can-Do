import { useEffect, useState } from 'react';
import { Download, FlaskConical, Upload, X } from 'lucide-react';
import {
  exportWorkspaceToMarkdown,
  triggerFileDownload,
} from '../domain/portability';
import { en } from '../i18n/en';
import type { WorkspaceData } from '../types/doc';

interface PortabilityModalProps {
  open: boolean;
  data: WorkspaceData;
  onClose: () => void;
  onImportMarkdown: (markdown: string, filename: string) => void;
  onRestoreJson: (nextData: WorkspaceData) => void;
  onLoadStressDataset: (scale: 'medium' | 'heavy') => void;
}

export function PortabilityModal({
  open,
  data,
  onClose,
  onImportMarkdown,
  onRestoreJson,
  onLoadStressDataset,
}: PortabilityModalProps) {
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleDownloadMd = () => {
    const md = exportWorkspaceToMarkdown(data);
    triggerFileDownload(
      `note-can-do-workspace-${new Date().toISOString().slice(0, 10)}.md`,
      md,
      'text/markdown;charset=utf-8',
    );
  };

  const handleDownloadJson = () => {
    triggerFileDownload(
      `note-can-do-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(data, null, 2),
      'application/json;charset=utf-8',
    );
  };

  const handleMarkdownFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      onImportMarkdown(text, file.name);
      setFeedback({
        kind: 'success',
        message: `Imported "${file.name}" (with frontmatter & inline tags) as a new note.`,
      });
    } catch {
      setFeedback({ kind: 'error', message: en.portability.importError });
    } finally {
      e.target.value = '';
    }
  };

  const handleJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WorkspaceData;
      if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.tabs)) {
        throw new Error('Invalid format');
      }
      onRestoreJson(parsed);
      setFeedback({
        kind: 'success',
        message: `Restored workspace from "${file.name}".`,
      });
    } catch {
      setFeedback({ kind: 'error', message: en.portability.importError });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="portability-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] shadow-lg">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <h2
            id="portability-title"
            className="text-base font-semibold text-[#111827]"
          >
            {en.portability.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={en.meta.close}
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <p className="text-sm text-[#4B5563] leading-relaxed">
            {en.portability.subtitle}
          </p>

          {feedback && (
            <div
              role="status"
              className={`rounded-md border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'success'
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
                  : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              {feedback.message}
            </div>
          )}

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[#111827]">Export</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadMd}
                className="inline-flex items-center gap-2 rounded-md bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{en.portability.exportMdButton}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="inline-flex items-center gap-2 rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB] transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{en.portability.exportJsonButton}</span>
              </button>
            </div>
          </div>

          <div className="border-t border-[#E5E7EB] pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-2 rounded-md border border-[#E5E7EB] p-3.5 hover:border-[#D1D5DB] cursor-pointer transition-colors">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                <Upload className="h-3.5 w-3.5 text-[#6B7280]" />
                <span>{en.portability.importMdHeading}</span>
              </span>
              <span className="text-xs text-[#6B7280]">
                Reads YAML frontmatter, headings, checklists, and #tag comments.
              </span>
              <input
                type="file"
                accept=".md,.markdown,.txt"
                onChange={handleMarkdownFile}
                className="sr-only"
              />
            </label>

            <label className="flex flex-col gap-2 rounded-md border border-[#E5E7EB] p-3.5 hover:border-[#D1D5DB] cursor-pointer transition-colors">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                <Upload className="h-3.5 w-3.5 text-[#6B7280]" />
                <span>{en.portability.importJsonHeading}</span>
              </span>
              <span className="text-xs text-[#6B7280]">
                Restores nested notes, unified tags, links, version history, and saved Task Hubs.
              </span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleJsonFile}
                className="sr-only"
              />
            </label>
          </div>

          <div className="border-t border-[#E5E7EB] pt-5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <FlaskConical className="h-3.5 w-3.5 text-[#6B7280]" />
              <span>Scale Stress-Test Datasets</span>
            </div>
            <p className="text-xs text-[#6B7280]">
              Load a synthetic workspace to see how tags, nested notes, and Task Hubs behave at scale. Download a JSON backup above first if you want to keep your current notes.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onLoadStressDataset('medium');
                  onClose();
                }}
                className="rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB] transition-colors whitespace-nowrap"
              >
                6-Month Realistic (35 tags · ~80 tasks)
              </button>
              <button
                type="button"
                onClick={() => {
                  onLoadStressDataset('heavy');
                  onClose();
                }}
                className="rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB] transition-colors whitespace-nowrap"
              >
                Heavy Stress Test (78 tags · ~240 tasks)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
