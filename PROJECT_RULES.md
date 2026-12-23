# Note Can Do Project Rules

These rules establish the non-negotiable engineering standards for **Note Can Do**, aligned with **Folio** so patterns, tests, and editor primitives can move cleanly between both projects. Every new feature, dependency, and UI component should comply with these pillars alongside the concrete interaction rules in [`UX_RULES.md`](./UX_RULES.md) and the Firestore invariants in [`security_spec.md`](./security_spec.md).

---

## 1. Permissive MIT Licensing
- **Project License:** Note Can Do is designed to remain releasable under the **MIT License**.
- **Allowed Dependency Licenses:** Only add packages with permissive, MIT-compatible licenses: **MIT**, **ISC**, **BSD-2-Clause / BSD-3-Clause**, **Apache-2.0**, or **SIL OFL-1.1** (for fonts).
- **Restricted Licenses:** Do **not** introduce copyleft dependencies (GPL, LGPL, AGPL, MPL-2.0) or commercial/source-available editor extensions (e.g., Tiptap Pro packages). Build custom editor features directly on MIT-licensed primitives.
- **Asset Hygiene:** Any bundled icons, fonts, or sample assets must be permissively licensed or original to the project.

---

## 2. Multilingual & Right-to-Left (BiDi) Support
- **Per-Block Directionality:** Writing surfaces should support mixed-language notes via `dir="auto"` on blocks and plaintext BiDi (`unicode-bidi: plaintext`) on raw Markdown views, with room for an explicit `Auto / LTR / RTL` override.
- **CSS Logical Properties Only:** Prefer logical CSS properties (`padding-inline-start`, `margin-inline-end`, `border-inline-start`, `inset-inline-start`) over physical `left`/`right` rules anywhere text flows or indents.
- **Mirrored Spatial Affordances:** Hover handles, popovers, drop indicators, and indentation rails should inspect block direction (`rtl` vs `ltr`) and mirror cleanly into the start gutter without clipping.
- **Script & IME Safety:**
  - Never intercept or mutate text during active IME composition (`isComposing` / `view.composing`).
  - Do not assume space-delimited words: respect CJK/Thai/Lao/Khmer scripts in text manipulation and use `Intl.Segmenter` (with Unicode fallback) for word counting.
  - Recognize international punctuation (e.g., Arabic `، ؛ ؟` and CJK `。 、 ！ ？ 「 」`).
  - Keep Markdown output clean UTF-8 without breaking non-Latin characters.
- **UI Localization Readiness:** Keep interface copy plain, concise, and free of concatenated grammar assumptions. Route UI labels through the centralized dictionary in `src/i18n/en.ts` so additional locales (LTR or RTL) can be added cleanly.

---

## 3. Accessibility Baseline — WCAG 2.2 Level AA
WCAG 2.2 Level AA is the mandatory baseline standard for all interactive features in Note Can Do.
- **Full Keyboard Parity:** Never lock functionality behind mouse hover or pointer dragging alone.
  - Block and note reordering, indenting, archiving, restoring, and task actions must remain reachable via keyboard as well as pointer controls.
  - Any future media/image tiles must be keyboard-focusable with full keyboard controls and descriptive `alt` text synchronized to Markdown `![alt](src)`.
- **Semantic Controls & ARIA States:**
  - Formatting, filter, and toggle buttons must provide explicit `aria-label` and `aria-pressed` (or `aria-expanded`) states rather than relying solely on tooltips or color.
  - Menus, drawers, tabs, and switches must use standard ARIA patterns (`aria-haspopup`, `aria-expanded`, `role="dialog"`, etc.).
- **Screen-Reader Feedback:** Transient confirmations (moved blocks, archived/restored notes, exported Markdown, sync updates, undo actions) should be announced via an `aria-live="polite"` status region (`role="status"`).
- **Focus Management & Navigation:**
  - Maintain the `"Skip to main content"` link as the first focusable element on the page.
  - Modals and slide-over drawers must autofocus their primary control, trap `Tab` focus while open, close on `Escape`, and restore focus to the triggering element on close.
  - Maintain visible `:focus-visible` focus rings on every interactive control.
- **Visual & Motion Comfort:**
  - Maintain WCAG AA contrast ratios ($\ge 4.5:1$ for normal text, $\ge 3:1$ for large text and UI boundaries) across light, tinted-note, and any future dark themes.
  - Respect `prefers-reduced-motion: reduce`.
  - Keep interactive target sizes comfortable ($\ge 24\times 24\text{px}$ WCAG 2.2 minimum; aim for $\ge 36$–$44\text{px}$ on touch devices).

---

## 4. Code Readability, Style & Maintainability
- **Self-Documenting Code First:** Write code so *what* it does is immediately clear to a human reader—prefer plain, descriptive names, shallow control flow (early returns over deep nesting), and small single-purpose functions over clever shorthand.
- **Comment the *Why*, Not the *What*:** Reserve comments for non-obvious *why* decisions: browser or focus quirks, BiDi geometry invariants, tree-cascade ordering, or deliberate trade-offs.
- **Strict Type Safety:** Avoid `any`; model data structures, component props, and domain helpers with explicit TypeScript interfaces, and work toward enabling `"strict": true` in `tsconfig.json`.
- **Separate Pure Logic from UI:** Keep all workspace, hierarchy, collation, inline-link, and portability logic in pure TypeScript modules under `src/domain/` and keep React components under `src/components/` focused on rendering and user interaction. Delete superseded code immediately rather than accumulating dead files.
- **Consistent Formatting & Linting Baseline:** Respect `.editorconfig` (UTF-8, LF line endings, 2-space indentation). Run `npm run lint` (`tsc --noEmit`) alongside automated tests before shipping changes.

---

## 5. Security & Safe Content Handling
- **Strict URL & Media Allowlisting:** Validate all link URLs (`http:`, `https:`, `mailto:`, `#anchor`, safe relative paths) and any future image sources (`http:`, `https:`, safe local assets, raster `data:image/*` excluding SVG). Explicitly block `javascript:`, `vbscript:`, `data:text/html`, and `data:image/svg+xml`.
- **Sanitized Markdown & Paste Parsing:** Strip dangerous tags (`script`, `iframe`, `object`, `embed`, `style`, `svg`, `form`), inline event handlers (`on*`), and unsafe attributes whenever importing Markdown or handling pasted content.
- **No Raw HTML String Injection:** Render formatted text, inline links, and editor nodes strictly through structured React/editor primitives—never via unsanitized `dangerouslySetInnerHTML` or raw HTML string interpolation.
- **Secret Boundaries & Cloud Hardening:** Never hardcode credentials or expose private API keys in client bundles. Enforce strict private ownership, verified-email checks, bounded payloads, and zero-PII storage in Firestore as specified in [`security_spec.md`](./security_spec.md).

---

## 6. Data Integrity, Undo & Zero Lock-In
- **Predictable, Atomic Undo/Redo:** Editor mutations and destructive workspace actions (deleting notes, archiving, bulk task updates, reordering) must push cleanly to the Undo stack so `Ctrl/Cmd+Z` reverts them reliably in one step.
- **Portable Open Standards:** Export and serialize standard CommonMark + GFM Markdown (with clean YAML frontmatter / standard HTML comments where metadata is needed) and full JSON backups so users can leave or back up at any time with zero lock-in.
- **Graceful Storage & Sync Safety:** Catch `localStorage` quota or access errors without losing in-memory edits, never silently overwrite remote or local workspaces on first-time sync, and preserve existing persistence/sync keys so user data is never orphaned across upgrades.

---

## 7. Typing Responsiveness & Media Hygiene
- **Zero-Lag Editing:** Keep keystroke handling immediate; debounce or defer secondary side effects such as cloud sync writes, heavy search indexing, or derived exports.
- **Media Hygiene (when images are added):** Downscale and compress oversized pasted/dropped raster images automatically, lazy-load thumbnails, and render resilient fallbacks if external images fail.
- **Smooth Motion:** Animate only compositor-friendly properties (`transform`, `opacity`) for drawers, hover controls, and transitions.

---

## 8. Automated Tests for Pure Logic
- **Cover High-Risk Invariants:** Maintain fast, systematic unit tests (**Vitest** / pure domain test suites) for `src/domain/` and `src/storage/`—including task checkbox cascading, actionable-leaf detection, repeat wake-ups, note/block reordering, tag inheritance & global rename/merge, `[[` internal link resolution & disambiguation, URL/HTML sanitization, and Markdown/JSON round-tripping.
- **Test Alongside Type-Checking:** Run automated tests (`npm test`) and `npm run lint` together before shipping changes, adding a regression test whenever a real-world bug is fixed.

---

## 9. Privacy-First Defaults
- **Local-First & Tracker-Free:** Keep notes local by default with zero hidden telemetry, analytics, or unsolicited third-party network calls.
- **Explicit Opt-In Sync:** Live Cloud Sync (Firestore) and Google Drive backup are strictly opt-in, store zero PII in Firestore, and only access the app's own dedicated workspace file in Drive.

---

## 10. Low-Clutter UX, Terminology & Customizability
- **Document-First Restraint:** Follow [`UX_RULES.md`](./UX_RULES.md) for Note Can Do's concrete interface rules—including **Notes / Sub-notes** terminology, tight parent–subtask proximity, quiet leaf metadata, zero-pill static metadata, generous sidebar targets, and pinned contextual actions.
- **Non-Destructive Customization:** Any customizable toolbars, sidebar variants, or view filters must keep keyboard shortcuts and live Markdown syntax working even when visual buttons are tucked away, and never let users hide the control needed to restore them.
- **Semantic CSS Tokens (Future Theming):** When adding user themes or appearance presets, drive writing-surface colors, typography, line height, and reading measure through semantic CSS custom properties (`--ncd-*` / `--folio-*`) and sanitize any user-authored CSS to block external `@import`, `url()`, `image-set()`, HTML tag breakouts, and legacy script bindings.

---

## 11. GitHub Branch Experiments & Integration Discipline
- **Clean `main`, Sacrificial Spike Branches:** Treat `main` as the calm, dependable integration branch where proven features live. Exploratory branches (e.g., `exp/sidebar`, `exp/task-hubs`) are **sacrificial by default**—they only earn a place on `main` once real usage proves the new design is clearly better.
- **Module-Scoped Experiments & Minimal Glue Edits:** Keep each experiment tightly scoped to its own feature boundary (such as `src/components/sidebar/` or `src/components/EmbeddedTaskHub.tsx` + `src/domain/taskCollation.ts`). Avoid unnecessary churn in shared glue files (`src/App.tsx`, `src/hooks/useDocWorkspace.ts`, `src/i18n/en.ts`), and prefer cleanly porting a winning component into `main` over forcing a tangled merge from a long-lived spike.
- **Additive, Backwards-Compatible Data Model:** Any experiment that extends `src/types/doc.ts` must add strictly **optional** fields with safe defaults. Never rename, remove, or repurpose existing persisted keys or IDs (`ARCHIVE_TAB_ID`, `DocTab`, `DocBlock`, `TaskHubConfig`) so older notes, backups, and `main` workspaces remain 100% readable.
- **Isolated Data & Config Boundaries:** Experimental branches—especially when run as separate AI Studio projects—must stay off live production Firestore data (use local browser storage, *Load Example Data*, or an imported JSON backup instead). Never merge project-specific environment or platform config (`metadata.json`, `firebase-applet-config.json`, `.env*`) from an experimental branch back into `main`.
- **Retire Temporary Variants Promptly:** Once an experimental direction proves itself and lands on `main`, remove superseded toggles or parallel legacy variants so `main` stays lean and legible.

---

## 12. User-Choice, Local-First & Storage-Agnostic Architecture
- **Local-First as the Source of Truth:** Note Can Do must always launch and operate instantaneously offline from local device storage with no required account, hosted server, or cloud vendor. Remote sync is strictly optional.
- **Canonical Plain-File Mental Model:** Design workspace state, Trash metadata, attachments, and non-purging revision history around a **portable folder of plain files** (human-readable Markdown + YAML frontmatter and self-contained JSON revision logs). Future backends—local folders (File System Access API), P2P sync (Syncthing), NAS / self-hosted shares (WebDAV, SMB), and bring-your-own cloud (Google Drive, S3, Dropbox)—should read and write this same canonical layout rather than bespoke vendor formats.
- **Pluggable Storage & Sync Adapters (Zero SDK Leakage):** Keep all persistence and sync implementations behind clean adapter boundaries in `src/storage/`. Components under `src/components/` and pure logic under `src/domain/` must never depend directly on Firebase, Google Drive, or any specific cloud SDK.
- **Firestore Is a Temporary Prototyping Adapter:** Treat the current Firebase/Firestore integration strictly as a convenient prototyping layer, not a permanent architectural foundation. Never build core product capabilities (search, task collation, revision history, Trash, tagging) on Firestore-only queries, server triggers, or proprietary document constraints.
- **Tiered Storage for Long-Term Accountability:** Keep active notes compact and fast to sync while spilling older revision snapshots (via `src/storage/coldHistoryStore.ts`) and any future large media into separate, self-contained records or files so every storage backend—whether a size-capped cloud API, a NAS, or a local folder—preserves full history cleanly without silent purging.

