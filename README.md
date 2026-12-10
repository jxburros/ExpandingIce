# ExpandingIce

A fiction-writing app inspired by the Snowflake Method. Start with a synopsis, expand any sentence or passage into a fuller draft, and repeat at whatever depth the story needs. One living manuscript; every earlier version stays one step away.

Built from `docs/ExpandingIce-Spec.md` (v0.3). One codebase runs on phone, tablet and desktop.

## Builds

| What | Command | Output |
| --- | --- | --- |
| Hosted, installable app | `npm run build` | `dist/`: upload to any static web host (HTTPS). Phones and desktops can then "Install" / "Add to Home Screen", and it works offline. |
| Single file | `npm run build:single` | `dist-single/index.html`: one self-contained file that opens straight from disk. |

Projects are stored on the device (IndexedDB). **More > Export > Full project archive** is the backup.

## Live site

Every push to `main` builds the app and publishes it to GitHub Pages (`.github/workflows/pages.yml`): https://jxburros.github.io/ExpandingIce/

## Develop

```
npm install
npm run dev            # local dev server
npm run build          # dist/         (PWA)
npm run build:single   # dist-single/  (one self-contained HTML file)
```

Stack: Vite, React, TipTap (ProseMirror), Yjs. No backend is required.

## Where things are

| File | Role |
| --- | --- |
| `src/schema.ts` | Document schema: chapters, scene breaks, and the three anchor marks (`prov`, `draft`, `note`). Expand shortcut, Expand mode, depth heatmap. |
| `src/store.ts` | `Project` = one Yjs document. Event log, notes, cuts, drafts, undo scope, local persistence, the example project. |
| `src/ops.ts` | Apply, return to source, Use a shorter version, Cut, Restore placement, notes, outline, moving chapters and scenes. |
| `src/sentences.ts` | Sentence detection (`Intl.Segmenter` plus fiction rules). |
| `src/sync.ts` | Sync framework and the three built-in adapters. |
| `src/exporters.ts` | .docx, Markdown, project archive, import. |
| `src/App.tsx`, `panels.tsx`, `dialogs.tsx`, `ui.tsx`, `styles.css` | Interface and the winter theme. |
| `sync-server/` | Optional self-hosted sync server (about 60 lines). |
| `docs/architecture.md` | Data model and sync design. |
| `docs/FORMAT.md` | The documented project archive format. |

## Spec coverage

**v1 (all included):** synopsis editor with formatting, chapters and scene breaks · Expand from the selection menu, Ctrl/Cmd + E, the toolbar button and the margin icon · Write panel with pinned source, Apply expansion, kept drafts · stepping back to the source · editing applied text without breaking provenance · Read and Outline views with depth and word count · passage notes and story notes · .docx, Markdown and archive export · the full data model · the light winter theme with reduced-motion support and a snowflake off switch · first-run example and tips.

**v2 items already included:** selections that cross earlier expansions (multi-parent history) · Use a shorter version, Cut, Restore with anchor-based placement, the Cuts list · moving chapters and scenes with their notes and history · chapters and scenes inside a draft · depth-map heatmap · Expand mode and Alt + double-click.

**Known gaps and simplifications**

- Restore "flag for review" selects the restored passage and tells you; it does not leave a persistent flag.
- Moving a scene into first position in a chapter drops its working label (the first scene has no break to carry one).
- No live cursors or presence for other devices. Concurrent edits merge automatically; there is no conflict screen.
- The .docx export covers body text, chapters, scene breaks, headings, quotes, bold and italic. No title page or running header yet.
- The darker "winter night" theme is not built (the spec puts it after v1).
- Two palette tones are slightly darker than proposed so text passes WCAG AA: filled buttons use `#3D74B0` instead of Winter Sky, and secondary text uses `#566C82` instead of Slate Frost.

`window.expandingIce` exposes `{ editor, project, ops }` in the browser console for debugging.
