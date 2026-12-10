import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/react';
import {
  Bold,
  Code,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react';

interface FolioToolbarProps {
  editor: Editor;
  /** Optional host-app slot rendered cleanly on the trailing edge of the bar */
  extraActions?: ReactNode;
}

/**
 * Calm, single-row formatting toolbar with explicit ARIA toggle states
 * and zero host-app coupling.
 */
export function FolioToolbar({ editor, extraActions }: FolioToolbarProps) {
  const btn = (active: boolean) =>
    `inline-flex h-7 w-7 items-center justify-center rounded transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
      active
        ? 'bg-[#E5E7EB] text-[#111827]'
        : 'text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]'
    } disabled:opacity-35 disabled:pointer-events-none`;

  const sep = (
    <span className="mx-1 h-4 w-px bg-[#E5E7EB] shrink-0" aria-hidden="true" />
  );

  return (
    <div
      role="toolbar"
      aria-label="Document formatting"
      onMouseDown={(e) => e.preventDefault()}
      className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F4F6] pb-2"
    >
      <div className="flex flex-wrap items-center gap-0.5">
        <button
          type="button"
          aria-label="Undo"
          disabled={!editor.can().undo()}
          onClick={() => editor.chain().focus().undo().run()}
          className={btn(false)}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Redo"
          disabled={!editor.can().redo()}
          onClick={() => editor.chain().focus().redo().run()}
          className={btn(false)}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        {sep}

        <button
          type="button"
          aria-label="Paragraph"
          aria-pressed={editor.isActive('paragraph')}
          onClick={() => editor.chain().focus().setParagraph().run()}
          className={btn(editor.isActive('paragraph'))}
        >
          <Pilcrow className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Heading 1"
          aria-pressed={editor.isActive('heading', { level: 1 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 1 }).run()
          }
          className={btn(editor.isActive('heading', { level: 1 }))}
        >
          <Heading1 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Heading 2"
          aria-pressed={editor.isActive('heading', { level: 2 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 2 }).run()
          }
          className={btn(editor.isActive('heading', { level: 2 }))}
        >
          <Heading2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Heading 3"
          aria-pressed={editor.isActive('heading', { level: 3 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 3 }).run()
          }
          className={btn(editor.isActive('heading', { level: 3 }))}
        >
          <Heading3 className="h-3.5 w-3.5" />
        </button>

        {sep}

        <button
          type="button"
          aria-label="Bold"
          aria-pressed={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={btn(editor.isActive('bold'))}
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Italic"
          aria-pressed={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={btn(editor.isActive('italic'))}
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Underline"
          aria-pressed={editor.isActive('underline')}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          className={btn(editor.isActive('underline'))}
        >
          <Underline className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Strikethrough"
          aria-pressed={editor.isActive('strike')}
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={btn(editor.isActive('strike'))}
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Inline code"
          aria-pressed={editor.isActive('code')}
          onClick={() => editor.chain().focus().toggleCode().run()}
          className={btn(editor.isActive('code'))}
        >
          <Code className="h-3.5 w-3.5" />
        </button>

        {sep}

        <button
          type="button"
          aria-label="Bullet list"
          aria-pressed={editor.isActive('bulletList')}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={btn(editor.isActive('bulletList'))}
        >
          <List className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Numbered list"
          aria-pressed={editor.isActive('orderedList')}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={btn(editor.isActive('orderedList'))}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Quote"
          aria-pressed={editor.isActive('blockquote')}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          className={btn(editor.isActive('blockquote'))}
        >
          <Quote className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Code block"
          aria-pressed={editor.isActive('codeBlock')}
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          className={btn(editor.isActive('codeBlock'))}
        >
          <Code2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Horizontal divider"
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
          className={btn(false)}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
      </div>

      {extraActions && (
        <div className="flex items-center gap-1.5 shrink-0">{extraActions}</div>
      )}
    </div>
  );
}
