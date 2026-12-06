# Note Can Do Architecture (Lean Map)

Note Can Do is a document-first task workspace with **one mental model: everything is a document**. There is no separate task database — tasks live directly inside nested notes, and live **Task Hub** blocks can be inserted inside any note to collate tasks from that note, its sub-notes, or the entire workspace.

## 4-Layer Structure (`src/`)

1. **`src/types/doc.ts`** — Core open data model (`DocTab`, `DocBlock` including `task-hub`, `TaskHubConfig`, `RepeatRule`, `WorkspaceData`).
2. **`src/domain/`** — Pure, UI-free logic (covered by Vitest via `npm test`):
   - `taskHierarchy.ts` — Downward-only checkbox cascade, actionable-parent / periphery detection, repeat wake-ups, and checklist reset.
   - `reorderEngine.ts` — Note tree helpers, subtree-preserving cross-note block moves, and drag-and-drop reordering for notes and blocks.
   - `taskCollation.ts` — Unified tag inheritance (`Note -> Heading -> Parent Task -> Task`), cross-note bridging, Task Hub selectors, and global tag rename/merge.
   - `taskEngine.ts` — Thin public barrel re-exporting the domain modules above.
   - `tabColors.ts` — Curated note palette and cascading lighter sub-note shade resolution for the sidebar, top canvas bar, and Task Hub rows.
   - `inlineLinks.ts` — Parser & resolver for inline formatting, web URLs, `[label](url)` links, `[[Note]]` / `[[Parent / Note]]` / `[[Note#Heading]]` / `[[#Heading]]` internal anchors, and wiki sub-note detection.
   - `portability.ts` — Open-standard Markdown (YAML frontmatter + HTML comment metadata, including `<!-- task-hub: ... -->`) and JSON export/import.
   - `dragState.ts` — Lightweight active-drag state shared between sidebar and editor HTML5 drag-and-drop handlers.
   - `__tests__/` — Automated Vitest suites (`taskHierarchy.test.ts`, `taskCollation.test.ts`, `reorderAndArchive.test.ts`, `inlineLinks.test.ts`, `portability.test.ts`).
3. **`src/storage/` & `src/hooks/`**:
   - `storageAdapter.ts` — Swappable persistence interface (`LocalStorageAdapter` always runs as an offline browser mirror).
   - `firebase.ts` & `firestoreSync.ts` — Real-time per-tab Live Cloud Sync via Firebase Auth + Firestore (secured by `firestore.rules`, zero PII stored).
   - `googleAuth.ts` & `googleDriveSync.ts` — Optional least-privilege Google Drive (`drive.file`) sync storing `draftline-workspace.json`, with in-memory OAuth token caching and explicit conflict/overwrite confirmation.
   - `useDocWorkspace.ts` & `useCloudSync.ts` — Workspace editing hook and automatic live cross-device sync controller with safe first-time link conflict choice.
4. **`src/components/`** — Focused, flat UI components:
   - `DocSidebar.tsx` — Nested coloured document tree (rooted at `Home`), live double-click tab renaming, drag-and-drop reordering/re-nesting, cross-tab block drop targets, heading outline, and open actionable task counts.
   - `DocumentEditor.tsx` + `editor/` (`editorMarkdown.ts`, `EditorBlockRow.tsx`, `RelatedTasksSection.tsx`) — Pageless white writing canvas with Markdown triggers, `/`-commands, `[[` internal link & `#tag` autocomplete, single-click inline links, drag-and-drop blocks, and embedded Task Hubs.
   - `EmbeddedTaskHub.tsx` — Quiet, branch-scoped live task list tinted by source tab colour, with a tucked-away Filter drawer and searchable tag picker.
   - `InlineRichText.tsx` — Safe React renderer for inline Markdown, web links, and internal anchor links.
   - `MetadataInspector.tsx` + `inspector/` (`TabColorSection.tsx`, `TagPickerSection.tsx`) — Slide-over drawer for tab colours, searchable tags with double-click global rename & merge warning, repeat cadence, due dates, tab moves, and reference links.
   - `DriveSyncModal.tsx` + `LiveCloudSyncPanel.tsx` — Unified Sync & Storage modal letting users switch between Live Cloud Sync, Local-Only mode, and Google Drive File backup.
   - `PortabilityModal.tsx` — Markdown/JSON export & import plus Medium/Heavy stress-test dataset loaders.
   - `ErrorBoundary.tsx` — Resilient top-level error boundary protecting the writing workspace.

## Anti-Bloat Rules
- Keep all business logic in pure functions under `src/domain/`.
- Split files before they grow unwieldy; keep components focused on one clear responsibility.
- Delete superseded code immediately rather than accumulating dead files.
- Keep external dependencies minimal.
