# Note Can Do Architecture (Lean Map)

Note Can Do is a document-first task workspace with **one mental model: everything is a document**. There is no separate task database — tasks live directly inside nested notes, and live **Task Hub** blocks can be inserted inside any note to collate tasks from that note, its sub-notes, or the entire workspace.

## 4-Layer Structure (`src/`)

1. **`src/types/doc.ts`** — Core open data model (`DocTab`, `DocBlock` including `task-hub`, `TaskHubConfig`, `RepeatRule`, `WorkspaceData`).
2. **`src/domain/`** — Pure, UI-free logic (covered by Vitest via `npm test`):
   - `taskHierarchy.ts` — Downward-only checkbox cascade, actionable-parent / periphery detection, repeat wake-ups, and checklist reset.
   - `reorderEngine.ts` — Note tree helpers, subtree-preserving cross-note block moves, and drag-and-drop reordering for notes and blocks.
   - `taskCollation.ts` — Unified tag inheritance (`Note -> Heading -> Parent Task -> Task`), cross-note bridging, Task Hub selectors, and global tag rename/merge.
   - `archiveEngine.ts` — Non-expiring **Trash** (`ARCHIVE_TAB_ID` preserved for compatibility), restore-to-origin path tracking, and `clearCompletedTasksInTab` (clearing completed one-off tasks into Version History).
   - `versionHistory.ts` — Compact reverse-delta hot history, self-contained overflow spillover snapshots, snapshot restore, and JSON revision audit log export.
   - `searchEngine.ts` — Instant workspace search across notes, headings, tasks, and `#tags` with opt-in Trash inclusion.
   - `taskEngine.ts` — Thin public barrel re-exporting the domain modules above.
   - `tabColors.ts` — Curated note palette and cascading lighter sub-note shade resolution for the sidebar, top canvas bar, and Task Hub rows.
   - `inlineLinks.ts` — Parser & resolver for inline formatting, web URLs, `[label](url)` links, `[[Note]]` / `[[Parent / Note]]` / `[[Note#Heading]]` / `[[#Heading]]` internal anchors, and wiki sub-note detection.
   - `portability.ts` — Open-standard Markdown (YAML frontmatter + HTML comment metadata, including `<!-- task-hub: ... -->`) and JSON export/import.
   - `dragState.ts` — Lightweight active-drag state shared between sidebar and editor HTML5 drag-and-drop handlers.
   - `__tests__/` — Automated Vitest suites (`taskHierarchy.test.ts`, `taskCollation.test.ts`, `reorderAndArchive.test.ts`, `inlineLinks.test.ts`, `portability.test.ts`).
3. **`src/storage/` & `src/hooks/`**:
   - `storageAdapter.ts` — Swappable persistence interface (`LocalStorageAdapter` always runs as the local-first primary store).
   - `uiPrefsStore.ts` — Local browser UI preference helper (Folio toolbar customization), keeping raw `localStorage` access out of UI components.
   - `coldHistoryStore.ts` — Local IndexedDB cold archive for overflowed revision snapshots (with user retention preference and permanent cleanup only when notes are permanently deleted from Trash).
   - `firebase.ts` & `firestoreSync.ts` — **Temporary prototyping sync adapter** via Firebase Auth + Firestore (secured by `firestore.rules`, zero PII stored); isolated behind `useCloudSync` so it can be replaced cleanly.
   - `googleAuth.ts` & `googleDriveSync.ts` — Optional least-privilege Google Drive (`drive.file`) sync storing `draftline-workspace.json`, with in-memory OAuth token caching and explicit conflict/overwrite confirmation.
   - `useDocWorkspace.ts`, `useCloudSync.ts`, `useGoogleDriveSync.ts`, & `useNoteRevisionHistory.ts` — Workspace editing hook, automatic live cross-device sync controller, Google Drive file sync controller, and hot+cold revision history hook keeping UI components storage-agnostic.
4. **`src/components/` & `src/folio-editor/`** — Focused, modular UI boundaries:
   - `sidebar/` (`Sidebar.tsx`, `types.ts`, `useSidebarDragDrop.ts`) + `DocSidebar.tsx` — Single canonical sidebar behind `DocSidebarProps` (clean baseline for branch experiments).
   - `DocumentEditor.tsx` + `editor/` (`editorMarkdown.ts`, `RelatedTasksSection.tsx`, `TrashIndexShelf.tsx`, `folioAdapter/` including `FolioNoteBody.tsx`, `FolioInlinePopovers.tsx`, and `FolioToolbarCustomizeModal.tsx`) — Pageless white writing canvas powered solely by the MIT-licensed Folio rich-text editor (`src/folio-editor/`, governed by `FOLIO_EDITOR_CONTRACT.md`).
   - `EmbeddedTaskHub.tsx` — Quiet, branch-scoped live task list tinted by source tab colour, with a tucked-away Filter drawer and searchable tag picker (isolated for Task Hub branch experiments).
   - `VersionHistoryDrawer.tsx` — Slide-over revision timeline powered by `useNoteRevisionHistory` spanning hot inline deltas + local cold archive snapshots, with retention controls and one-click JSON audit export.
   - `InlineRichText.tsx` — Safe React renderer for inline Markdown, web links, and internal anchor links.
   - `MetadataInspector.tsx` + `inspector/` (`TabColorSection.tsx`, `TagPickerSection.tsx`) — Slide-over drawer for note colours, searchable tags with double-click global rename & merge warning, repeat cadence, due dates, note moves, and reference links.
   - `DriveSyncModal.tsx` + `LiveCloudSyncPanel.tsx` — Unified Sync & Storage modal powered by `useCloudSync` and `useGoogleDriveSync` (designed to grow into user-chosen local folder, BYO cloud, NAS/WebDAV, or P2P backends).
   - `PortabilityModal.tsx` — Markdown/JSON export & import plus Medium/Heavy stress-test dataset loaders.
   - `ErrorBoundary.tsx` — Resilient top-level error boundary protecting the writing workspace.

## Anti-Bloat, Branching & Storage Boundaries
- Keep all business logic in pure functions under `src/domain/`.
- Split files before they grow unwieldy; keep components focused on one clear responsibility.
- Delete superseded code immediately rather than accumulating dead files.
- Keep external dependencies minimal.
- Follow Pillars 11 and 12 of [`PROJECT_RULES.md`](./PROJECT_RULES.md) for sacrificial GitHub branch experiments (e.g., `exp/sidebar`, `exp/task-hubs`) and storage-agnostic, local-first adapter design.

