# Note Can Do UX & UI Rules (Living Document)

Short, concrete interaction and visual rules that govern how Note Can Do looks and behaves. These work alongside the broader engineering standards in [`PROJECT_RULES.md`](./PROJECT_RULES.md) and the shared editor boundary in [`FOLIO_EDITOR_CONTRACT.md`](./FOLIO_EDITOR_CONTRACT.md). Add a rule whenever real usage reveals a quirk, and check new features against all three documents before shipping.

---

## 1. Focus Management & Keyboard Flow
- **Focus follows creation:** Creating a new Note or Sub-note immediately moves keyboard focus to the **Note title** input in the main editor (and closes the mobile sidebar if open), never leaving focus stranded on the sidebar button.
- **Title-to-body flow:** Pressing **Enter** or **ArrowDown** inside the Note title moves focus directly into the first editable block of the note. Pressing **ArrowUp** at the start of the first block moves focus back up to the Note title.
- **Preserved standard Tab order:** Keep natural `Tab` / `Shift+Tab` traversal intact so keyboard-only users can still reach header controls (`Add tags`, `History`, `Colour`, `Export .md`) without traps.
- **Overlay discipline:** Every modal or slide-over drawer (`Search`, `Version History`, `Inspector`, `Delete Note`) autofocuses its primary input or action on open, closes cleanly on **Escape**, and returns focus cleanly on close.

## 2. Terminology & Copy
- **Notes, not Tabs:** Always refer to documents as **Notes** and nested children as **Sub-notes** in visible UI copy, labels, tooltips, and notifications.
- **Plain, concise wording:** Prefer short imperative labels (`Restore note`, `Save checkpoint`, `Clear 3 done`, `Move to Trash`) over vague or jargon-heavy phrasing.

## 3. Visual Restraint & Scannability
- **Document-first canvas:** Keep the editing canvas crisp white and generous with whitespace; controls stay quiet until hovered or focused.
- **Tight parent–subtask proximity:** Keep **parent tasks** (tasks with nested subtasks below them) on a single line so nothing visually separates a parent from its children. Use faint vertical indent rails to tether nested subtasks directly to their parent.
- **Intact metadata on actionable leaves:** Actionable leaf tasks (tasks with no subtasks beneath them) keep their quiet, unboxed metadata (`#tags`, due date, repeat, links) directly underneath so it stays scannable at a glance without breaking parent–child grouping. Parent tasks surface their metadata as compact inline icons at the right edge with crisp, hover-only tooltips (never stacked with native browser `title` tooltips and never stuck open after clicking).
- **Zero pills on static metadata:** Separate inline metadata (tags, dates, origin paths, counts) with subtle middots (`·`) and clean typography rather than stacked pill badges.
- **Aligned numbers:** Render counts, timestamps, and progress indicators with `tabular-nums` so columns and lists stay visually steady.
- **No noisy chrome:** Never add telemetry panels, pulsing status dots, or unsolicited promotional/AI clutter.

## 4. Predictable Actions, Target Sizing & Reversibility
- **No dead clicks (click-anywhere canvas):** Clicking something should produce a helpful action unless it is visually obvious that it is static. Clicking any blank space below the last block on a note canvas focuses the end of the note (or appends a fresh empty paragraph after non-text blocks like Task Hubs, image collages, or dividers) rather than forcing users to hunt for a narrow empty line; static labels, counts, and timestamps stay visually quiet with default cursors.
- **Generous, forgiving sidebar targets (Fitts's Law):** Clicking anywhere on a collapsed sidebar Note row (except `+` and `#`) selects the note and expands its sub-note stack. Clicking an already-expanded Note row selects it *without* collapsing it—only clicking an already-selected expanded Note row (or its chevron arrow directly) collapses the stack. Double-clicking a note row opens the Note Details drawer (with the note title editable and focused) without changing its expanded state.
- **Subtle hierarchical sidebar indent:** Step nested sub-note blocks (including colored surfaces and active highlights) slightly inward using relative `rem` units (`0.5rem` per level) so parent–child structure reads immediately without wasting sidebar width.
- **Pinned contextual actions:** Keep active-note actions (`Move to Trash` on active notes; `Restore Note` and `Delete permanently` inside Trash; `Empty Trash` on the Trash root) pinned in the static sidebar footer rather than inside the scrolling notes list so they remain reachable as the workspace grows.
- **Never drag-only:** Drag-and-drop is a convenient accelerator, never the only way to move or restore a note or task. Every trashed note has a visible one-click **Restore** button.
- **Remember context & non-expiring Trash:** Moving a note to **Trash** records its timestamp and original parent path so **Restore** returns it straight to where it lived (falling back to Home only if the original parent no longer exists). Trash never auto-purges; notes are permanently erased only when explicitly deleted from inside Trash (with confirmation).
- **Accountable revision history:** Clearing completed tasks (`Clear N done`) saves a labeled checkpoint in that note’s **Version History** before removing them rather than dumping them into a separate note. Hot revisions stay compactly inline on the note, while older revisions spill automatically into local cold archive storage (configurable in Version History, with one-click JSON history export) so records are never silently lost.
