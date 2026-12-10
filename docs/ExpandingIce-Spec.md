# ExpandingIce

**Product spec · v0.3**

ExpandingIce is a fiction-writing app inspired by the Snowflake Method. Start with a synopsis, expand any sentence or passage into a more detailed draft, and repeat at whatever depth the story needs. When the manuscript has more detail than the reader needs, shorten or cut passages while keeping the writing that led to them available.

Unlike stage-by-stage Snowflake workflows, ExpandingIce keeps one living manuscript. The synopsis grows into the novel in place, and every earlier version stays one step away.

**Product principles**

- One manuscript, readable in story order at every depth.
- Nothing the writer has written is ever lost.
- Local-first. The writer's files live on the writer's device.
- Writer-first. No AI writing features in the first version. An optional local assistant may be considered later.
- Easy to use. A new writer should be able to write a synopsis and make a first expansion without instructions.
- Calm and wintry. The look is quiet snow: white, pale blue, soft light. It sets a mood and never competes with the writing (§9).

## 1. The writing loop

1. **Write the synopsis.** Begin in a continuous editor. Add chapters and scenes whenever they become useful.
2. **Choose a passage.** Select a sentence or a custom range and choose **Expand** (see §2 for entry points).
3. **Expand it.** Write in a side panel with the original text pinned above the draft.
4. **Apply the expansion.** The draft replaces the selected text in the manuscript. The original remains accessible from the expansion.
5. **Repeat or revise.** Expand any part of the new text, including a fragment, or condense a passage and keep the longer version for reference.

Different parts of the story can sit at different depths. The manuscript might contain a fully drafted opening scene, two summary sentences where a middle chapter will go, and a detailed ending. It remains readable in story order at every stage.

## 2. Editor and Write panel

Double-clicking normally selects a word, and writers use it constantly while editing. ExpandingIce does not take over that gesture by default. Expansion uses explicit entry points instead.

| Interaction | Expected behavior |
| --- | --- |
| Select text, then choose **Expand** from the selection menu | Open the Write panel for the exact selection. This is the primary entry point on every platform, including keyboard and touch. |
| Keyboard shortcut (proposed: Ctrl/Cmd + E) | With a selection: expand that exact range. With only a cursor: expand the sentence containing the cursor. |
| Gutter icon | An **Expand** icon appears in the margin beside the sentence or paragraph under the pointer or cursor. Clicking it expands the sentence under the cursor or the active selection. |
| **Expand mode** (toggle) | While on, hovering highlights the sentence beneath the pointer with a color block, including each line of a wrapped sentence. Clicking a highlighted sentence opens the Write panel. Selecting text and clicking inside the selection expands the exact selection. Off by default so drafting stays uncluttered. |
| Modifier + double-click (optional, setting) | Opens the Write panel for the sentence, or for the selection if the click lands inside one. Plain double-click keeps its normal word-selection behavior. |
| Open the Write panel | The manuscript narrows on the left. The Write panel takes the larger share on the right, with the exact source text pinned at its top. The source stays highlighted in the manuscript after the pointer moves away. |
| Type in the Write panel | The draft stays separate from the active manuscript until the writer applies it. The same formatting tools are available in both editors. |
| Choose **Apply expansion** | Replace exactly the selected range, including any formatting or breaks the writer adds inside it. Preserve the surrounding text and formatting. Close the panel, restore the manuscript's full width, and return the writer to the updated passage. |

A selection can be part of a sentence, several sentences, or text across paragraphs. It can also span text from earlier expansions. For example, expanding only *with a bag already packed* in *Noah answered the door with a bag already packed.* can produce *Noah answered the door with his duffel over one shoulder, keys already in his hand.* The opening words and period stay in place.

**Sentence detection.** Sentence boundaries must handle dialogue and quotation marks, abbreviations (*Mr.*, *Dr.*, *St.*), ellipses, em-dash interruptions, and nested quotes. Use a locale-aware segmenter (such as `Intl.Segmenter`) as the baseline, with fiction-specific rules on top. When detection is wrong, the writer can always fall back to a manual selection.

## 3. Editing applied text

Writers will edit expanded text directly in the manuscript, for example to fix a typo or tighten a line. That must not break the link to the source.

- Edits inside an applied expansion keep it linked to its source. The expansion's history records the text as first applied, and the manuscript holds the current text.
- If an edit deletes an expansion's entire text, treat it as a **Cut** (§5): the text and its history remain recoverable.
- If an edit or selection crosses an expansion boundary, the boundary adjusts to the new text. Expansion boundaries are history, not walls, and never block an edit.
- Undo and redo cover both manuscript edits and Apply, Shorten, Cut, and Restore actions.

## 4. Manuscript, outline, and reading view

| View | Purpose |
| --- | --- |
| **Manuscript** | Write and revise in story order. Open expansions, add structure, and access notes. |
| **Outline** | Navigate and reorder chapters and scenes. From an expanded passage, revisit the sentence or range it grew from. |
| **Read** | Read the current manuscript as one continuous draft. Applied expansions replace their source text here. Any passage still at synopsis depth appears as written. |
| **Depth map** | Show how developed each part of the story is. In the outline, each chapter and scene shows its expansion depth and word count. An optional heatmap overlay in the manuscript shades passages from synopsis-level to fully drafted, so the writer can spot the parts that still need work. |

**Chapters.** Start a chapter at the cursor. Give it a title or use automatic numbering. Jump to chapters in the outline or move a chapter with its scenes.

**Scenes.** Insert a scene break at the cursor or mark selected text as a scene. A scene can have a working label in the outline while appearing as a simple break in Read. Scenes can stand on their own before chapters are added.

**Formatting.** Support italics, bold, headings, block quotes, and paragraph breaks in the manuscript and Write panel. Chapters and scene breaks also serve as navigation points.

Chapters and scenes can be added inside an expansion before it is applied. One expansion can become several scenes. One scene can contain several expansions. When a scene moves, its passage notes and expansion history travel with it.

## 5. Shortening and cutting

| Action | Effect |
| --- | --- |
| **Fold** | Collapse a developed passage in the outline for easier navigation. The manuscript still reads in full. |
| **Use a shorter version** | Put a condensed version into the manuscript and retain the longer version for reference or restoration. The writer can use the original synopsis wording or write a new short version. |
| **Cut** | Remove a selected passage from the active manuscript. Keep the cut text recoverable with its notes and expansion history. |
| **Restore** | Bring cut or replaced text back into the manuscript (placement rules below). |

Earlier expansion boundaries never have to dictate a revision. If the strongest version of a scene starts midway through one expansion and ends partway into the next, the writer can select across both and revise the passage together.

**Restore placement.** Each cut records anchors for the text immediately before and after it.

- If both anchors still exist and are still next to each other, restore the text in its original position.
- If only one anchor survives, restore the text next to that anchor and flag the passage for review.
- If neither anchor survives, or the surrounding text has changed beyond recognition, open the cut in a **Restore** panel. The writer chooses where to place it, or copies it out.
- Restoring a shorter version's longer original follows the same rules.
- Cut text lives in a project-wide **Cuts** list, searchable by text and filterable by chapter or scene.

## 6. Notes

- **Passage notes.** While the Write panel is open, use **Add note** beside the pinned source to annotate that exact sentence or range. The writer can also select text in the expansion draft and annotate it. A source note saves independently of **Apply expansion** and remains accessible after an expansion replaces the source. Notes on draft text travel with that text when the expansion is applied.
- **Story notes.** A freeform project notebook for timelines, character details, worldbuilding, and open questions. Open it from the manuscript or reveal it inside the Write panel with the source and draft still available.

A passage note might ask, *Could Eli start to shift here?* The story notebook might hold the rule, *Strong emotion can trigger a partial shift at any time. Resisting gets harder closer to the full moon.* The question stays with the scene and the rule is available throughout the project.

## 7. Data model

The data model must be settled before UI work begins, because every other feature depends on it.

Because selections can cross earlier expansions, expansion history is not a simple tree of nested containers. The proposed model:

- **Active document.** The current manuscript as rich text, with structure (chapters and scenes) and formatting.
- **Stable anchors.** Positions in the text that survive edits before, after, and around them (for example, CRDT-style or mark-based positions). Expansions, notes, cuts, and scenes attach to anchors, not to raw character offsets.
- **Event log.** An append-only record of every Apply, Shorten, Cut, and Restore. Each entry stores:
  - the source text as it was when selected,
  - the anchored range it replaced,
  - the text that replaced it,
  - links to any earlier events whose text the range overlapped.
- **Provenance.** Each span of active text carries the ID of the event that produced it. When a span came from text that crossed two earlier expansions, it links to both.

**"Return to source" behavior.** From any passage, the writer can step back one level at a time: the text this passage replaced, then the text that one replaced, and so on, back to the synopsis. When a passage came from a selection that crossed several earlier expansions, the history view shows each of them in story order.

**Storage.** Projects are local files (or a local database) on the writer's device. The format must be documented and must round-trip through export and import without losing history.

## 8. Export

| Format | Contents |
| --- | --- |
| **.docx** | The current manuscript, formatted for submission (standard manuscript format option: 12 pt, double-spaced, scene-break markers, chapter page breaks). |
| **Markdown** | The current manuscript with chapter headings and scene breaks. |
| **Full project archive** | Manuscript, expansion history, notes, cuts, and story notebook in the documented project format, for backup or moving between devices. |

Export always uses the active manuscript, exactly as the Read view shows it.

## 9. Visual design

The app should feel like a quiet, snowy morning: bright, soft, and calm. The writing is always the most important thing on screen. Decoration stays in the margins.

### Color

Whites and pale blues, with one deeper blue reserved for text and key actions so everything stays readable. Proposed starting palette:

| Role | Color | Use |
| --- | --- | --- |
| Snow | `#FFFFFF` | Manuscript and Write panel page surface |
| Frost | `#F4F8FC` | App background behind the pages |
| Mist | `#E8F1F9` | Sidebars, outline, toolbars, menus |
| Ice | `#D6E8F7` | Hover, selected sentence, source highlight in the manuscript |
| Glacier | `#A9CCEB` | Active states, depth-map mid tones, focus rings |
| Winter Sky | `#4A86C5` | Buttons, links, primary actions such as **Expand** and **Apply expansion** |
| Deep Night | `#1F3550` | Body text and headings |
| Slate Frost | `#5D7389` | Secondary text, labels, word counts |

- Body text must meet WCAG AA contrast (4.5:1) on every background. Pale blues are for surfaces and highlights only, never for text.
- Warnings and destructive actions (such as Cut) use a soft berry red (proposed `#C2566B`) so they stand out without breaking the palette.
- **Depth map** shading runs from Frost (synopsis-level) through Ice and Glacier to Winter Sky (fully drafted), like snow building up.

### No borders

Nothing is separated by lines or outlined boxes. Separate areas with:

- **Tone:** panels sit on slightly different shades (Snow page on a Frost background, Mist sidebars).
- **Space:** generous padding and margins.
- **Soft shadow:** a very light, blue-tinted shadow under floating elements such as menus, the selection menu, and the Write panel's pinned source.

Inputs, buttons, and cards use filled shapes with rounded corners (proposed 8–12 px radius), not outlines. Keyboard focus is shown with a soft Glacier glow, which must stay clearly visible for keyboard users.

### Typography

- Manuscript and Write panel: a comfortable serif for long reading and writing (for example Literata or Source Serif), with an option to switch to sans-serif.
- Interface: a clean, rounded sans-serif (for example Nunito Sans or Inter).
- Comfortable line length (about 60–75 characters) and generous line spacing in the manuscript.

### Snowflake embellishment

Snowflakes add character without pulling attention from the writing.

- **Where they can appear:** the app icon and logo, empty states (a new project, an empty Cuts list, an empty notebook), section dividers in the outline, the scene-break marker in the manuscript (a small snowflake glyph in place of `* * *`, exported as a plain scene break), and faint watermark flakes in the corners of the app background.
- **Where they never appear:** over or behind manuscript text, inside the Write panel's draft area, or anywhere they could be mistaken for text or punctuation.
- **Style:** thin-line, six-pointed, in Ice or Glacier at low opacity. Decorative flakes are static; only loading indicators and brief confirmations move.
- **Nesting motif:** the snowflake grows from one center into branches, like a synopsis growing into a novel. The **Expand** icon can be a small flake that branches out when pressed.
- A setting lets writers turn decorative snowflakes off entirely.

### Loading and motion

- **Loading indicators** are snowflakes: a single flake that slowly rotates, or one that draws its branches outward from the center. They are used for opening a project, exporting, importing, and restoring a large history.
- **Apply expansion** confirmation: a brief, soft frost shimmer over the updated passage (under one second), then the text settles.
- **Opening the Write panel:** the manuscript and panel slide smoothly into the split. No bouncing.
- No falling-snow effects over the editor.
- When the system's **reduce motion** setting is on, replace all animations with simple fades or static flakes.

### Ease of use

- The main path (write → select → **Expand** → **Apply expansion**) is visible at all times and never hidden in a menu.
- A first-run example project (a short synopsis with one applied expansion) shows how the loop works by example, with an optional three-step tip overlay.
- Plain labels on actions (**Expand**, **Apply expansion**, **Use a shorter version**, **Cut**, **Restore**), not icons alone.
- Large, easy click and touch targets (at least 44 × 44 px on touch).
- Every destructive action can be undone, so the writer never has to be afraid to try something.

A darker "winter night" theme (deep navy with pale blue text and silver flakes) can follow after v1.

## 10. Proposed interaction defaults

- Open the desktop split at roughly 40% manuscript and 60% Write.
- Use the selection-menu **Expand** action and keyboard shortcut as the primary entry points. Expand mode and modifier + double-click are optional.
- Keep an unapplied draft available when its panel is closed. Reopening that source resumes the draft.
- Keep the selected source and its expansions linked through edits, moves, shortening, cutting, and restoration.

## 11. Release plan

### First usable version (v1)

The core loop, done well:

- Synopsis editor with basic formatting, chapters, and scene breaks.
- Expand via selection menu and keyboard shortcut. Expand a sentence or any single selection, including one inside earlier applied text.
- Write panel, Apply expansion, and stepping back to the source.
- Editing applied text without breaking provenance (§3).
- Read and Outline views, with depth and word count in the outline.
- Passage notes and Story notes.
- Export to .docx and Markdown, plus the full project archive.
- The full data model (§7), even where v1 exposes only part of it in the UI.
- The light winter theme (§9): palette, borderless layout, snowflake loading indicators, decorative flakes with an off switch, and reduced-motion support.

v1 walkthroughs:

- Start with a synopsis and expand a sentence. Before applying, Read still shows the synopsis sentence. After applying, Read shows the expansion in its place and the Write panel closes.
- Expand part of a sentence and a selection across paragraphs. Verify each operation replaces the exact range.
- Expand a sentence inside newly applied text. Return to the original source from either level.
- Fix a typo inside an applied expansion. Verify the expansion still links to its source.
- Add a passage note and close Write without applying. Reopen it and verify the note is available. Open Story Notes while drafting and return to the same draft.
- Export to .docx and verify it matches the Read view.

### v2

The features with the most edge cases:

- Selections that cross two or more earlier expansions, with multi-parent history.
- **Use a shorter version**, **Cut**, **Restore**, and the Cuts list.
- Moving scenes with their notes and expansion history.
- Chapters and scenes created inside an expansion before it is applied.
- Depth-map heatmap overlay.
- Expand mode and modifier + double-click.

v2 walkthroughs:

- Expand text that crosses two earlier expansions. Verify the exact range is replaced and both histories remain reachable.
- Add two scenes within an expansion and apply it. Move one scene and verify its notes and expansion history follow.
- Shorten a developed passage, cut it, and restore it. Verify Read follows the active version and the discarded writing remains recoverable.
- Cut a passage, then edit the text around it until both anchors are gone. Verify Restore opens the placement panel.
