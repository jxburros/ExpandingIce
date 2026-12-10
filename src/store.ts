import * as Y from 'yjs'
import { IndexeddbPersistence } from 'y-indexeddb'
import { prosemirrorJSONToYXmlFragment, ySyncPluginKey } from 'y-prosemirror'
import { schema } from './schema'

export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5)
export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

// Small key/value store for device-level preferences. Falls back to memory if storage is unavailable.
const mem: Record<string, string> = {}
export const kv = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem(k); if (v != null) return JSON.parse(v) } catch {}
    return k in mem ? JSON.parse(mem[k]) : d
  },
  set(k: string, v: any) { const s = JSON.stringify(v); mem[k] = s; try { localStorage.setItem(k, s) } catch {} },
}

export type ProjectInfo = { id: string; title: string; updated: number }
export const listProjects = () => kv.get<ProjectInfo[]>('ei.projects', [])
export function touchProject(info: ProjectInfo) {
  const all = listProjects().filter(p => p.id !== info.id)
  kv.set('ei.projects', [info, ...all])
}
export function forgetProject(id: string) {
  kv.set('ei.projects', listProjects().filter(p => p.id !== id))
  const p = cache.get(id)
  if (p) { p.persistence?.destroy?.(); p.doc.destroy(); cache.delete(id) }
  try { indexedDB.deleteDatabase('expandingice-' + id) } catch {}
}

export type IceEvent = {
  id: string; type: 'apply' | 'shorten' | 'restore-version'; ts: number
  sourceText: string; source: any; text: string; replacement?: any
  parents: string[]; depth: number; sourceDepth: number; restoredFrom?: string
}
export type Cut = { id: string; ts: number; text: string; slice: any; before: string; after: string; section: string; parents: string[]; restored: boolean; auto?: boolean }
export type PNote = { id: string; text: string; quote: string; ts: number; draftId?: string; sourceOf?: string }

/**
 * One project = one Y.Doc (a CRDT). Everything that must sync lives in it:
 *   manuscript (XmlFragment) · notebook (XmlFragment) · events (Array, the event log)
 *   notes / cuts / drafts (Maps by id) · meta (Map)
 */
export class Project {
  doc = new Y.Doc()
  frag = this.doc.getXmlFragment('manuscript')
  notebook = this.doc.getXmlFragment('notebook')
  events = this.doc.getArray<IceEvent>('events')
  notes = this.doc.getMap<PNote>('notes')
  cuts = this.doc.getMap<Cut>('cuts')
  drafts = this.doc.getMap<any>('drafts')
  meta = this.doc.getMap<any>('meta')
  persistence: any = null
  persisted = false
  um: Y.UndoManager | null = null
  private _events: Map<string, IceEvent> | null = null
  constructor(public id: string) { this.events.observe(() => { this._events = null }) }

  get title(): string { return this.meta.get('title') || 'Untitled project' }
  eventMap() { return this._events || (this._events = new Map(this.events.toArray().map(e => [e.id, e]))) }
  depthOf = (id: string) => this.eventMap().get(id)?.depth ?? 0
  /** App-level changes that should be undoable together with manuscript edits. */
  act(fn: () => void) { this.doc.transact(fn, 'app') }
  /** Undo covers manuscript edits and Apply, Shorten, Cut and Restore records. */
  makeUndoManager = () => (this.um = new Y.UndoManager([this.frag, this.events, this.notes, this.cuts], {
    trackedOrigins: new Set<any>([ySyncPluginKey, 'app']),
    captureTransaction: tr => tr.meta.get('addToHistory') !== false,
  }))
}

const cache = new Map<string, Project>()
export async function openProject(id: string, init?: (p: Project) => void): Promise<Project> {
  if (cache.has(id)) return cache.get(id)!
  const p = new Project(id)
  try {
    p.persistence = new IndexeddbPersistence('expandingice-' + id, p.doc)
    await Promise.race([p.persistence.whenSynced, wait(4000).then(() => { throw new Error('timeout') })])
    p.persisted = true
  } catch { p.persisted = false }
  if (!p.meta.get('id')) p.doc.transact(() => { p.meta.set('id', id); p.meta.set('format', 1); init?.(p) }, 'init')
  cache.set(id, p)
  return p
}

export function seed(p: Project, o: { title: string; manuscript?: any; notebook?: any; events?: IceEvent[]; notes?: PNote[]; cuts?: Cut[]; drafts?: Record<string, any> }) {
  p.meta.set('title', o.title); p.meta.set('created', Date.now())
  if (o.manuscript) prosemirrorJSONToYXmlFragment(schema, o.manuscript, p.frag)
  if (o.notebook) prosemirrorJSONToYXmlFragment(schema, o.notebook, p.notebook)
  if (o.events?.length) p.events.push(o.events)
  o.notes?.forEach(n => p.notes.set(n.id, n))
  o.cuts?.forEach(c => p.cuts.set(c.id, c))
  Object.entries(o.drafts || {}).forEach(([k, v]) => p.drafts.set(k, v))
}

export async function createProject(o: Parameters<typeof seed>[1], id = uid()) {
  const p = await openProject(id, p => seed(p, o))
  touchProject({ id, title: p.title, updated: Date.now() })
  return p
}

// ---- first-run example -------------------------------------------------------------------------
const t = (text: string, ...marks: any[]) => (marks.length ? { type: 'text', text, marks } : { type: 'text', text })
const para = (...content: any[]) => ({ type: 'paragraph', content })
export const exampleProject = () => {
  const src = 'Noah answered the door with a bag already packed.'
  const rep = 'Noah answered the door with his duffel over one shoulder, keys already in his hand. He didn’t say hello. He looked past Eli at the tree line, then up at the sky, as if checking how much evening they had left.'
  return {
    title: 'Example: Marrow Lake',
    manuscript: { type: 'doc', content: [
      para(t('Eli comes home to Marrow Lake three days before the full moon, hoping nobody remembers what happened the last time.')),
      para(t(rep, { type: 'prov', attrs: { id: 'example1' } }), t(' He has been waiting for this.')),
      para(t('They drive north to the cabin, and on the way Eli learns that Noah has known the truth for years. '), t('The closer they get, the harder it is for Eli to keep his hands steady on the wheel.', { type: 'note', attrs: { id: 'examplenote' } })),
      para(t('On the night of the full moon, Eli has to decide whether to run or to let Noah see.')),
      para(t('By morning, one of them has made a promise that cannot be taken back.')),
    ] },
    notebook: { type: 'doc', content: [
      { type: 'heading', attrs: { level: 3 }, content: [t('Rules')] },
      para(t('Strong emotion can trigger a partial shift at any time. Resisting gets harder closer to the full moon.')),
    ] },
    events: [{ id: 'example1', type: 'apply', ts: Date.now(), sourceText: src, source: { content: [t(src)] }, text: rep, parents: [], depth: 1, sourceDepth: 0 } as IceEvent],
    notes: [{ id: 'examplenote', text: 'Could Eli start to shift here?', quote: 'The closer they get, the harder it is for Eli to keep his hands steady on the wheel.', ts: Date.now() }],
  }
}
