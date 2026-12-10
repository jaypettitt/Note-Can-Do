import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  Bold,
  Check,
  Code,
  Italic,
  Link2,
  Strikethrough,
  Underline,
  Unlink,
  X,
} from 'lucide-react';
import { sanitizeUrl } from './sanitize';

interface SelectionBubbleProps {
  editor: Editor;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

interface BubbleCoords {
  top: number;
  left: number;
}

/**
 * Floating WYSIWYG formatting bubble shown cleanly above non-empty text selections.
 * Uses inline link entry validated by sanitizeUrl (never window.prompt).
 */
export function SelectionBubble({ editor, containerRef }: SelectionBubbleProps) {
  const [coords, setCoords] = useState<BubbleCoords | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const linkInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const updatePosition = () => {
      const container = containerRef.current;
      if (!container) {
        setCoords(null);
        return;
      }

      const { selection } = editor.state;
      if (selection.empty || !editor.isFocused && !linkMode) {
        if (!linkMode) setCoords(null);
        return;
      }

      // Do not show bubble inside code blocks or on atomic non-text selections
      if (editor.isActive('codeBlock') || !selection.$from.parent.isTextblock) {
        setCoords(null);
        return;
      }

      try {
        const start = editor.view.coordsAtPos(selection.from);
        const end = editor.view.coordsAtPos(selection.to);
        const containerRect = container.getBoundingClientRect();
        const centerX = (start.left + end.right) / 2 - containerRect.left;
        const clampedLeft = Math.max(
          110,
          Math.min(containerRect.width - 110, centerX),
        );
        const top = Math.max(4, start.top - containerRect.top - 44);
        setCoords({ top, left: clampedLeft });
      } catch {
        setCoords(null);
      }
    };

    editor.on('selectionUpdate', updatePosition);
    editor.on('transaction', updatePosition);
    editor.on('blur', () => {
      if (!linkMode) setCoords(null);
    });

    return () => {
      editor.off('selectionUpdate', updatePosition);
      editor.off('transaction', updatePosition);
    };
  }, [editor, containerRef, linkMode]);

  useEffect(() => {
    if (linkMode) {
      linkInputRef.current?.focus();
    }
  }, [linkMode]);

  if (!coords) return null;

  const openLinkInput = () => {
    const existing = (editor.getAttributes('link').href as string | undefined) ?? '';
    setLinkUrl(existing);
    setLinkError(null);
    setLinkMode(true);
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkMode(false);
      return;
    }
    const safe = sanitizeUrl(trimmed);
    if (!safe) {
      setLinkError('Enter a valid http(s) or mailto link.');
      return;
    }
    editor
      .chain()
      .focus()
      .extendMarkRange('link')
      .setLink({ href: safe })
      .run();
    setLinkMode(false);
    setLinkError(null);
  };

  const btnClass = (active: boolean) =>
    `inline-flex h-7 w-7 items-center justify-center rounded transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
      active
        ? 'bg-[#111827] text-white'
        : 'text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827]'
    }`;

  return (
    <div
      role="toolbar"
      aria-label="Text formatting"
      onMouseDown={(e) => {
        if (!linkMode) e.preventDefault();
      }}
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        transform: 'translateX(-50%)',
      }}
      className="absolute z-30 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-1.5 py-1 shadow-md transition-opacity duration-150"
    >
      {linkMode ? (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <input
              ref={linkInputRef}
              type="url"
              value={linkUrl}
              onChange={(e) => {
                setLinkUrl(e.target.value);
                setLinkError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setLinkMode(false);
                  editor.commands.focus();
                }
              }}
              placeholder="https://example.com"
              className="w-48 rounded border border-[#D1D5DB] px-2 py-0.5 text-xs text-[#111827] focus:border-[#1D4ED8] focus:outline-none"
            />
            <button
              type="button"
              onClick={applyLink}
              aria-label="Apply link"
              className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setLinkMode(false);
                editor.commands.focus();
              }}
              aria-label="Cancel link"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {linkError && (
            <p className="text-[11px] text-[#DC2626] px-0.5">{linkError}</p>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label="Bold"
            aria-pressed={editor.isActive('bold')}
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={btnClass(editor.isActive('bold'))}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Italic"
            aria-pressed={editor.isActive('italic')}
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={btnClass(editor.isActive('italic'))}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Underline"
            aria-pressed={editor.isActive('underline')}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={btnClass(editor.isActive('underline'))}
          >
            <Underline className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Strikethrough"
            aria-pressed={editor.isActive('strike')}
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={btnClass(editor.isActive('strike'))}
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Inline code"
            aria-pressed={editor.isActive('code')}
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={btnClass(editor.isActive('code'))}
          >
            <Code className="h-3.5 w-3.5" />
          </button>
          <span className="mx-0.5 h-4 w-px bg-[#E5E7EB]" aria-hidden="true" />
          <button
            type="button"
            aria-label="Add or edit link"
            aria-pressed={editor.isActive('link')}
            onClick={openLinkInput}
            className={btnClass(editor.isActive('link'))}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          {editor.isActive('link') && (
            <button
              type="button"
              aria-label="Remove link"
              onClick={() =>
                editor.chain().focus().extendMarkRange('link').unsetLink().run()
              }
              className={btnClass(false)}
            >
              <Unlink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
