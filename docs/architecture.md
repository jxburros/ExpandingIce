# Architecture

## Data model (spec §7)

A project is one **Yjs document** (a CRDT). Everything that must survive and sync lives in it:

| Shared type | Name | Contents |
| --- | --- | --- |
| XmlFragment | `manuscript` | The active document: rich text, chapters, scene breaks, formatting, anchor marks. |
| XmlFragment | `notebook` | Story notes. |
| Array | `events` | The event log: one entry per Apply, Shorten and version restore. |
| Map | `notes` | Passage notes by id. |
| Map | `cuts` | Cut passages by id (explicit cuts and whole-expansion deletions). |
| Map | `drafts` | Unapplied Write-panel drafts by id. |
| Map | `meta` | `id`, `title`, `created`, `format`. |

**Stable anchors** are marks on the text, so they move with it through edits, reordering and sync:

- `prov {id}`: provenance. Every span of active text carries the id of the event that produced it. Synopsis text has none.
- `draft {id}`: the source range of an open or unapplied draft.
- `note {id}`: a passage note anchor (notes may overlap).

**Event entry**

```
{ id, type: 'apply' | 'shorten' | 'restore-version', ts,
  sourceText, source,        // the replaced text, plain and as a rich slice (with its own marks)
  text, replacement,         // what replaced it
  parents: [eventId],        // every earlier event whose text the range overlapped
  depth, sourceDepth }
```

Because `parents` is a list, history is a graph, not a tree: a selection that crosses two earlier expansions links to both. "Return to source" walks `parents` one level at a time (`ops.chain`). "Use this version" finds everything descended from an event (`ops.rangeOfEvent`) and puts that event's `source` back, logging a new event whose own source is the longer writing, so nothing is lost.

**Cuts** record the text, its rich slice, and ~60 characters of context before and after. Restore looks for those anchors: both adjacent → original place; one → beside it, selected for review; neither → the placement bar.

**Undo** is one Yjs UndoManager over `manuscript`, `events`, `notes` and `cuts`, so undoing an Apply also removes its log entry, and undoing a Cut removes the cut record.

## Sync framework

Since the project is a CRDT, syncing is only "get Yjs updates from one device to another, in any order". Edits made offline on two devices merge without overwriting each other, including the event log.

```ts
interface SyncAdapter {
  id: string
  label: string
  connect(project: Project, status: (s: SyncStatus) => void): () => void   // returns disconnect
}
```

`SyncManager.adapters()` lists the active adapters. Built in:

| Adapter | Transport | Status |
| --- | --- | --- |
| `tabsAdapter` | BroadcastChannel between tabs on one device | Always on. |
| `websocketAdapter(url)` | Any y-websocket server, e.g. `sync-server/` | Set the address in More > Sync and storage. |
| `cloudAdapter` | The signed-in person's private storage when the app runs as a Claude artifact | Incremental update documents, folded into a snapshot periodically. |

There is also **sync by file**: importing a project archive into a device that already has that project merges the two.

To add a transport (WebRTC, Dropbox folder, your own API): implement `connect` so that it (1) applies remote updates with `Y.applyUpdate(project.doc, update, ORIGIN)` and (2) sends local ones from `project.doc.on('update', (update, origin) => origin !== ORIGIN && send(update))`, then add it to `SyncManager.adapters()`.

### Self-hosted server

```
cd sync-server
npm install
PORT=1234 TOKEN=choose-a-secret npm start
```

Put it behind HTTPS (a reverse proxy), then enter `wss://your-host/?token=choose-a-secret` in the app on each device. To bring a project to a new device, copy its **project code** from the Sync dialog and use **Open a project by code** there. The server keeps one merged copy per project in `sync-server/data/`.
