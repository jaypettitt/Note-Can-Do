import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import type { AnyExtension, JSONContent } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Underline from '@tiptap/extension-underline';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { GripVertical } from 'lucide-react';
import {
  KeyboardBlockMove,
  findBlockDropTarget,
  findHoveredBlock,
  getDraggableBlocks,
  getHandleBounds,
  moveDraggableBlock,
  type BlockDropTarget,
  type DraggableBlock,
  type HandleBounds,
} from './blockDrag';
import { FolioToolbar } from './FolioToolbar';
import { SelectionBubble } from './SelectionBubble';
import { isSafeUrl } from './sanitize';
import { SmartInlineDrop } from './smartInlineDrop';

export interface FolioRichEditorProps {
  /** Initial / synced ProseMirror JSON document */
  content: JSONContent;
  /** Stable identifier for the current document (e.g., note ID) */
  contentKey: string;
  /**
   * Optional hash/signature that changes when the host updates the document
   * externally (e.g. Task Hub toggle, Undo, or metadata drawer edit).
   */
  externalSyncKey?: string;
  /** Plugin slot for host-specific Tiptap nodes, marks, or ProseMirror plugins */
  extraExtensions?: AnyExtension[];
  /** Fires ONLY on actual user edits — never on initial mount or read-only switches */
  onDocUpdate?: (doc: JSONContent, editor: Editor) => void;
  /** Optional callback whenever the underlying editor instance mounts/unmounts */
  onEditorReady?: (editor: Editor | null) => void;
  /** Optional slot for host-app buttons on the right of the formatting bar */
  extraToolbarActions?: (editor: Editor) => ReactNode;
  /** Optional overlay rendered inside the editor container (e.g., autocomplete menus) */
  renderOverlay?: (editor: Editor) => ReactNode;
  placeholder?: string;
  readOnly?: boolean;
}

interface HandleVisual extends HandleBounds {
  block: DraggableBlock;
}

interface DragGhost {
  label: string;
  subtreeCount: number;
  x: number;
  y: number;
}

/**
 * Reusable, zero-host-dependency Folio rich-text editor core.
 * Provides continuous WYSIWYG + Markdown typing shortcuts, SmartInlineDrop
 * phrase dragging, full-height block grab handles with nesting/outdenting,
 * Alt+Arrow keyboard moves, and clean extension slots for host applications.
 */
export function FolioRichEditor({
  content,
  contentKey,
  externalSyncKey,
  extraExtensions = [],
  onDocUpdate,
  onEditorReady,
  extraToolbarActions,
  renderOverlay,
  placeholder = 'Write freely, use Markdown (#, **bold**, > ), or drag phrases to rearrange...',
  readOnly = false,
}: FolioRichEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const suppressUpdateRef = useRef(false);
  const lastContentKeyRef = useRef(contentKey);
  const lastExternalSyncRef = useRef(externalSyncKey);
  const onDocUpdateRef = useRef(onDocUpdate);
  onDocUpdateRef.current = onDocUpdate;

  const [liveStatus, setLiveStatus] = useState('');
  const [hovered, setHovered] = useState<HandleVisual | null>(null);
  const [dropTarget, setDropTarget] = useState<BlockDropTarget | null>(null);
  const [dragGhost, setDragGhost] = useState<DragGhost | null>(null);
  const isDraggingBlockRef = useRef(false);
  const isHoveringHandleRef = useRef(false);

  const announce = useCallback((message: string) => {
    setLiveStatus(message);
  }, []);

  const editor = useEditor({
    immediatelyRender: true,
    editable: !readOnly,
    content,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: false,
        underline: false,
      }),
      Underline,
      Link.configure({
        openOnClick: true,
        autolink: true,
        linkOnPaste: true,
        validate: (href) => isSafeUrl(href),
        HTMLAttributes: {
          rel: 'noopener noreferrer nofollow',
          target: '_blank',
          class:
            'text-[#1D4ED8] underline decoration-[#93C5FD] underline-offset-2 hover:text-[#1E40AF]',
        },
      }),
      Placeholder.configure({
        placeholder,
      }),
      SmartInlineDrop.configure({
        isSmartSpacingEnabled: () => true,
        onSmartDropFeedback: announce,
      }),
      KeyboardBlockMove.configure({
        onMoveFeedback: announce,
      }),
      ...extraExtensions,
    ],
    editorProps: {
      attributes: {
        class: 'folio-prosemirror focus:outline-none min-h-[48vh]',
        dir: 'auto',
      },
    },
    onUpdate({ editor: ed, transaction }) {
      if (suppressUpdateRef.current || !transaction.docChanged) return;
      onDocUpdateRef.current?.(ed.getJSON(), ed);
    },
  });

  useEffect(() => {
    onEditorReady?.(editor ?? null);
    return () => onEditorReady?.(null);
  }, [editor, onEditorReady]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  // Sync document cleanly when switching notes OR when host mutates data externally
  useEffect(() => {
    if (!editor) return;
    const keyChanged = lastContentKeyRef.current !== contentKey;
    const externalChanged = lastExternalSyncRef.current !== externalSyncKey;
    if (!keyChanged && !externalChanged) return;

    lastContentKeyRef.current = contentKey;
    lastExternalSyncRef.current = externalSyncKey;

    const prevSelection = editor.state.selection;
    suppressUpdateRef.current = true;
    try {
      editor.commands.setContent(content, { emitUpdate: false });
      if (!keyChanged) {
        const maxPos = editor.state.doc.content.size;
        const clampedFrom = Math.min(prevSelection.from, maxPos);
        const clampedTo = Math.min(prevSelection.to, maxPos);
        editor.commands.setTextSelection({ from: clampedFrom, to: clampedTo });
      }
    } finally {
      suppressUpdateRef.current = false;
    }
    setHovered(null);
  }, [editor, content, contentKey, externalSyncKey]);

  const handleMouseMove = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      if (
        !editor ||
        readOnly ||
        isDraggingBlockRef.current ||
        isHoveringHandleRef.current
      ) {
        return;
      }
      const container = containerRef.current;
      if (!container) return;
      const containerRect = container.getBoundingClientRect();
      const blocks = getDraggableBlocks(editor.view);
      const found = findHoveredBlock(blocks, e.clientY, e.clientX, containerRect);
      if (!found) {
        setHovered(null);
        return;
      }

      const bounds = getHandleBounds(found, containerRect);

      setHovered((prev) => {
        if (
          prev &&
          prev.block.pos === found.pos &&
          Math.abs(prev.top - bounds.top) < 1 &&
          Math.abs(prev.left - bounds.left) < 1 &&
          Math.abs(prev.height - bounds.height) < 1
        ) {
          return prev;
        }
        return { block: found, ...bounds };
      });
    },
    [editor, readOnly],
  );

  const handleMouseLeave = useCallback(() => {
    if (!isDraggingBlockRef.current) {
      isHoveringHandleRef.current = false;
      setHovered(null);
    }
  }, []);

  const handleStartBlockDrag = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, block: DraggableBlock) => {
      if (!editor || readOnly || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const container = containerRef.current;
      if (!container) return;

      isDraggingBlockRef.current = true;
      setDragGhost({
        label: block.label,
        subtreeCount: block.subtreeCount,
        x: e.clientX,
        y: e.clientY,
      });

      let latestDrop: BlockDropTarget | null = null;

      const onPointerMove = (moveEvent: PointerEvent) => {
        const containerRect = container.getBoundingClientRect();
        const freshBlocks = getDraggableBlocks(editor.view);
        const freshDragged =
          freshBlocks.find((b) => b.pos === block.pos) ?? block;
        latestDrop = findBlockDropTarget(
          freshBlocks,
          freshDragged,
          moveEvent.clientX,
          moveEvent.clientY,
          containerRect,
        );
        setDropTarget(latestDrop);
        setDragGhost({
          label: freshDragged.label,
          subtreeCount: freshDragged.subtreeCount,
          x: moveEvent.clientX,
          y: moveEvent.clientY,
        });
      };

      const finishDrag = (commit: boolean) => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        isDraggingBlockRef.current = false;
        isHoveringHandleRef.current = false;
        setDragGhost(null);
        setDropTarget(null);
        setHovered(null);

        if (commit && latestDrop) {
          const freshBlocks = getDraggableBlocks(editor.view);
          const freshDragged =
            freshBlocks.find((b) => b.pos === block.pos) ?? block;
          const freshTarget =
            freshBlocks.find((b) => b.pos === latestDrop!.target.pos) ??
            latestDrop.target;
          const moved = moveDraggableBlock(
            editor.view,
            freshDragged,
            freshTarget,
            latestDrop.placement,
          );
          if (moved) {
            const msg =
              latestDrop.placement === 'inside'
                ? `Nested inside ${freshTarget.label}`
                : latestDrop.actionHint === 'Outdent'
                  ? 'Outdented item'
                  : 'Reordered block';
            announce(msg);
          }
        }
      };

      const onPointerUp = () => finishDrag(true);
      const onPointerCancel = () => finishDrag(false);

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [editor, readOnly, announce],
  );

  if (!editor) return null;

  return (
    <div className="folio-editor-root">
      {!readOnly && (
        <FolioToolbar
          editor={editor}
          extraActions={extraToolbarActions?.(editor)}
        />
      )}

      <div
        ref={containerRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="relative sm:-mx-8 sm:px-8"
      >
        {!readOnly && (
          <SelectionBubble editor={editor} containerRef={containerRef} />
        )}

        {/* Full-height hover block drag handle matching the hovered block's height */}
        {hovered && !readOnly && (
          <button
            type="button"
            aria-label={`Drag block: ${hovered.block.label} (or use Alt+Up/Down)`}
            title={
              hovered.block.kind === 'listItem' ||
              hovered.block.kind === 'indentable'
                ? 'Drag to reorder, nest inside another item, or pull left to outdent (Alt+↑ / Alt+↓)'
                : 'Drag to reorder block (Alt+↑ / Alt+↓)'
            }
            onMouseEnter={() => {
              isHoveringHandleRef.current = true;
            }}
            onMouseLeave={() => {
              isHoveringHandleRef.current = false;
            }}
            onPointerDown={(e) => handleStartBlockDrag(e, hovered.block)}
            style={{
              top: `${hovered.top}px`,
              left: `${hovered.left}px`,
              height: `${hovered.height}px`,
            }}
            className="group/handle hidden sm:inline-flex absolute z-20 w-[26px] items-center justify-center rounded-[5px] text-[#9CA3AF] hover:bg-[#F3F4F6]/90 hover:text-[#374151] cursor-grab active:cursor-grabbing transition-colors"
          >
            {hovered.isTall && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1.5 bottom-1.5 w-[2px] rounded-full bg-[#E5E7EB] group-hover/handle:bg-[#9CA3AF] transition-colors"
              />
            )}
            <span
              className={`relative z-10 inline-flex items-center justify-center rounded ${
                hovered.isTall
                  ? 'bg-[#FFFFFF]/90 py-0.5 group-hover/handle:bg-[#F3F4F6]'
                  : ''
              }`}
            >
              <GripVertical className="h-3.5 w-3.5" />
            </span>
          </button>
        )}

        {/* Parent row highlight when dropping inside a task or list item */}
        {dropTarget?.placement === 'inside' && dropTarget.highlightRect && (
          <div
            aria-hidden="true"
            style={{
              top: `${dropTarget.highlightRect.top}px`,
              left: `${dropTarget.highlightRect.left}px`,
              width: `${dropTarget.highlightRect.width}px`,
              height: `${dropTarget.highlightRect.height}px`,
            }}
            className="pointer-events-none absolute z-20 rounded-md bg-[#1D4ED8]/[0.06] ring-1 ring-[#1D4ED8]/25"
          />
        )}

        {/* Drop insertion indicator with inline-start anchor dot */}
        {dropTarget && (
          <div
            aria-hidden="true"
            style={{
              top: `${dropTarget.lineY}px`,
              left: `${dropTarget.lineLeft}px`,
              width: `${dropTarget.lineWidth}px`,
            }}
            className="pointer-events-none absolute z-30 h-[2px] rounded-full bg-[#1D4ED8]"
          >
            <span
              className={`absolute top-1/2 -translate-y-1/2 h-[7px] w-[7px] rounded-full bg-[#1D4ED8] ${
                dropTarget.isRtl ? '-right-[3px]' : '-left-[3px]'
              }`}
            />
          </div>
        )}

        {/* Floating drag ghost */}
        {dragGhost && (
          <div
            aria-hidden="true"
            style={{
              left: `${dragGhost.x + 14}px`,
              top: `${dragGhost.y + 14}px`,
            }}
            className="pointer-events-none fixed z-50 max-w-xs rounded-md border border-[#D1D5DB] bg-[#FFFFFF]/95 px-2.5 py-1.5 text-xs shadow-md"
          >
            <div className="flex items-center gap-1.5 font-medium text-[#111827]">
              <span className="truncate">{dragGhost.label}</span>
              {dragGhost.subtreeCount > 1 && (
                <span className="shrink-0 font-mono text-[10px] text-[#6B7280]">
                  +{dragGhost.subtreeCount - 1}
                </span>
              )}
            </div>
            {dropTarget?.actionHint && (
              <div className="mt-0.5 truncate text-[11px] font-medium text-[#1D4ED8]">
                {dropTarget.placement === 'inside' ? '↳ ' : '↰ '}
                {dropTarget.actionHint}
              </div>
            )}
          </div>
        )}

        <EditorContent editor={editor} />

        {renderOverlay?.(editor)}

        {/* Polite screen-reader status region (WCAG 2.2 AA) */}
        <div role="status" aria-live="polite" className="sr-only">
          {liveStatus}
        </div>
      </div>
    </div>
  );
}
