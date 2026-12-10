# Project archive format (version 1)

A full project archive is one JSON file named `<title>.expandingice.json`.

```
{
  "format": "expandingice-archive",
  "version": 1,
  "exportedAt": "2026-12-10T21:00:00.000Z",
  "project":   { "id": "…", "title": "…", "created": 1765400000000 },
  "manuscript": { "type": "doc", "content": [ … ] },   // ProseMirror JSON
  "notebook":   { "type": "doc", "content": [ … ] },   // story notes, ProseMirror JSON
  "events":  [ { "id", "type", "ts", "sourceText", "source", "text", "replacement", "parents", "depth", "sourceDepth", "restoredFrom"? } ],
  "notes":   [ { "id", "text", "quote", "ts", "draftId"?, "sourceOf"? } ],
  "cuts":    [ { "id", "ts", "text", "slice", "before", "after", "section", "parents", "restored", "auto"? } ],
  "drafts":  { "<draftId>": { "id", "kind": "expand" | "shorten", "created", "content", "applied"? } },
  "crdt": "<base64 Yjs update>"
}
```

## Manuscript nodes and marks

Nodes: `paragraph`, `chapter` (text = optional title; numbering is automatic), `sceneBreak` (`attrs.label` = working label), `heading` (`attrs.level` 2 or 3), `blockquote`, `hardBreak`, `text`.

Marks: `bold`, `italic`, and the anchors `prov`, `draft`, `note`, each with `attrs.id`. `prov.id` refers to an entry in `events`; `note.id` to an entry in `notes`; `draft.id` to a key in `drafts`.

## Round trip

- `crdt` is the complete project state (Yjs update, base64). Import applies it, so export → import loses nothing: manuscript, history, notes, cuts, drafts and notebook all come back, with the same project id.
- Importing into a device that already has the project **merges** the two copies.
- The other fields are the same data in readable form, for inspection, backup tooling and conversion. If `crdt` is absent, import rebuilds a new project from them.
- Readers must reject a `version` higher than they understand.
