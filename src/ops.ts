// Manuscript operations: Expand / Apply, Shorten, Cut, Restore, notes, outline, moves.
import { Fragment, Slice } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { Project, uid, IceEvent, Cut } from './store'
import { sentenceRangeAt } from './sentences'

export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0)

export function markRange(doc: any, name: string, id: string): { from: number; to: number } | null {
  let from = -1, to = -1
  doc.descendants((n: any, pos: number) => {
    if (n.isText && n.marks.some((m: any) => m.type.name === name && m.attrs.id === id)) { if (from < 0) from = pos; to = pos + n.nodeSize }
  })
  return from < 0 ? null : { from, to }
}
export function markIdsInRange(doc: any, from: number, to: number, name: string): string[] {
  const ids: string[] = []
  doc.nodesBetween(from, to, (n: any) => {
    if (n.isText) n.marks.forEach((m: any) => { if (m.type.name === name && !ids.includes(m.attrs.id)) ids.push(m.attrs.id) })
  })
  return ids
}
export function provAt(state: any): string | null {
  const { $from, empty, from } = state.selection
  const marks = empty ? $from.marks() : (state.doc.nodeAt(from)?.marks || [])
  return marks.find((m: any) => m.type.name === 'prov')?.attrs.id ?? (empty ? $from.nodeAfter?.marks.find((m: any) => m.type.name === 'prov')?.attrs.id ?? null : null)
}
export function marksInJSON(json: any, name: string, out: string[] = []): string[] {
  if (!json) return out
  json.marks?.forEach((m: any) => { if (m.type === name && !out.includes(m.attrs.id)) out.push(m.attrs.id) })
  ;(json.content || []).forEach((c: any) => marksInJSON(c, name, out))
  return out
}

/** Re-mark every text node: drop draft marks, set provenance to `provId`. */
function remark(schema: any, frag: Fragment, provId: string, parent?: any): Fragment {
  const prov = schema.marks.prov.create({ id: provId }), out: any[] = []
  frag.forEach((n: any) => {
    if (n.isText) {
      const keep = n.marks.filter((m: any) => m.type.name !== 'prov' && m.type.name !== 'draft')
      out.push(parent && !parent.type.allowsMarkType(prov.type) ? n.mark([]) : n.mark(prov.addToSet(keep)))
    } else out.push(n.copy(remark(schema, n.content, provId, n)))
  })
  return Fragment.fromArray(out)
}
const openness = (frag: Fragment) => ({
  start: frag.firstChild?.type.name === 'paragraph' ? 1 : 0,
  end: frag.lastChild?.type.name === 'paragraph' ? 1 : 0,
})
const anchors = (doc: any, from: number, to: number) => ({
  before: doc.textBetween(Math.max(0, from - 90), from, '\n').slice(-60),
  after: doc.textBetween(to, Math.min(doc.content.size, to + 90), '\n').slice(0, 60),
})

// ---- Expand / Write panel ----------------------------------------------------------------------
export function currentRange(editor: any): { from: number; to: number } | null {
  const sel = editor.state.selection
  if (!sel.empty) return { from: sel.from, to: sel.to }
  return sentenceRangeAt(editor.state.doc, sel.from)
}

/** Open (or resume) a draft for a manuscript range. The range is anchored with a draft mark. */
export function openDraft(editor: any, project: Project, from: number, to: number, kind: 'expand' | 'shorten' = 'expand'): string | null {
  const { doc, schema } = editor.state
  if (!doc.textBetween(from, to, ' ').trim()) return null
  const existing = markIdsInRange(doc, from, to, 'draft').find(id => project.drafts.get(id))
  if (existing) return existing
  const id = uid()
  editor.view.dispatch(editor.state.tr.addMark(from, to, schema.marks.draft.create({ id })).setMeta('addToHistory', false))
  if (!markRange(editor.state.doc, 'draft', id)) return null
  project.doc.transact(() => project.drafts.set(id, { id, kind, created: Date.now(), content: null }), 'draft')
  return id
}
export const draftIsEmpty = (json: any) => !json || !JSON.stringify(json).match(/"text":"[^"]*\S|"type":"(sceneBreak|chapter)"/)
export function saveDraft(project: Project, id: string, content: any) {
  const d = project.drafts.get(id)
  if (d && !d.applied) project.doc.transact(() => project.drafts.set(id, { ...d, content }), 'draft')
}
/** Closing a panel keeps a non-empty draft; an empty one releases its source. */
export function releaseDraftIfEmpty(editor: any, project: Project, id: string) {
  const d = project.drafts.get(id)
  if (!d || d.applied || !draftIsEmpty(d.content)) return
  if (editor && !editor.isDestroyed) {
    const r = markRange(editor.state.doc, 'draft', id)
    if (r) editor.view.dispatch(editor.state.tr.removeMark(r.from, r.to, editor.schema.marks.draft).setMeta('addToHistory', false))
  }
  project.doc.transact(() => project.drafts.delete(id), 'draft')
}

function record(editor: any, project: Project, tr: any, ev: IceEvent, extra?: () => void) {
  project.um?.stopCapturing()
  editor.view.dispatch(tr.setMeta('app', true).scrollIntoView())
  project.act(() => { project.events.push([ev]); extra?.() })
  project.um?.stopCapturing()
}

/** Apply expansion: replace exactly the source range with the draft, and log the event. */
export function applyDraft(editor: any, project: Project, draftId: string, draftJSON: any): string | null {
  const { doc, schema } = editor.state
  const r = markRange(doc, 'draft', draftId), d = project.drafts.get(draftId)
  if (!r || !d || draftIsEmpty(draftJSON)) return null
  const id = uid(), parents = markIdsInRange(doc, r.from, r.to, 'prov')
  const sourceDepth = Math.max(0, ...parents.map(project.depthOf))
  const draftDoc = schema.nodeFromJSON(draftJSON)
  const content = remark(schema, draftDoc.content, id)
  const o = openness(content)
  const ev: IceEvent = {
    id, type: d.kind === 'shorten' ? 'shorten' : 'apply', ts: Date.now(),
    sourceText: doc.textBetween(r.from, r.to, '\n\n'), source: doc.slice(r.from, r.to).toJSON(),
    text: draftDoc.textBetween(0, draftDoc.content.size, '\n\n'), replacement: draftJSON,
    parents, sourceDepth, depth: d.kind === 'shorten' ? Math.max(0, sourceDepth - 1) : sourceDepth + 1,
  }
  const noteIds = markIdsInRange(doc, r.from, r.to, 'note')
  const tr = editor.state.tr.replaceRange(r.from, r.to, new Slice(content, o.start, o.end))
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(r.from + 1, tr.doc.content.size))))
  record(editor, project, tr, ev, () => {
    noteIds.forEach(n => { const note = project.notes.get(n); if (note) project.notes.set(n, { ...note, sourceOf: id }) })
  })
  project.doc.transact(() => project.drafts.set(draftId, { ...d, content: draftJSON, applied: true }), 'draft')
  return id
}

// ---- Return to source --------------------------------------------------------------------------
/** Every event whose text descends from `id` (inclusive). */
export function descendants(project: Project, id: string): Set<string> {
  const set = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    project.events.forEach(e => { if (!set.has(e.id) && e.parents.some(p => set.has(p))) { set.add(e.id); grew = true } })
  }
  return set
}
export function rangeOfEvent(doc: any, project: Project, id: string) {
  const set = descendants(project, id)
  let from = -1, to = -1
  doc.descendants((n: any, pos: number) => {
    if (n.isText && n.marks.some((m: any) => m.type.name === 'prov' && set.has(m.attrs.id))) { if (from < 0) from = pos; to = pos + n.nodeSize }
  })
  return from < 0 ? null : { from, to }
}
/** Steps back from an event, one level at a time, in story order. */
export function chain(project: Project, id: string) {
  const out: { ev: IceEvent; level: number }[] = [], seen = new Set<string>()
  const walk = (eid: string, level: number) => {
    const ev = project.eventMap().get(eid)
    if (!ev || seen.has(eid)) return
    seen.add(eid); out.push({ ev, level })
    ev.parents.forEach(p => walk(p, level + 1))
  }
  walk(id, 1)
  return out
}
/** Use a shorter (earlier) version: put an event's source back in place of everything that grew from it. */
export function useVersion(editor: any, project: Project, eventId: string): boolean {
  const { doc, schema } = editor.state
  const target = project.eventMap().get(eventId), r = rangeOfEvent(doc, project, eventId)
  if (!target || !r) return false
  const id = uid(), src = Slice.fromJSON(schema, target.source)
  const ev: IceEvent = {
    id, type: 'restore-version', ts: Date.now(), restoredFrom: eventId,
    sourceText: doc.textBetween(r.from, r.to, '\n\n'), source: doc.slice(r.from, r.to).toJSON(), text: target.sourceText,
    parents: markIdsInRange(doc, r.from, r.to, 'prov'), depth: target.sourceDepth ?? 0, sourceDepth: project.depthOf(eventId),
  }
  const tr = editor.state.tr.replaceRange(r.from, r.to, new Slice(remark(schema, src.content, id), src.openStart, src.openEnd))
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(r.from + 1, tr.doc.content.size))))
  record(editor, project, tr, ev)
  return true
}

// ---- Cut / Restore -----------------------------------------------------------------------------
function makeCut(doc: any, project: Project, from: number, to: number, auto: boolean): Cut {
  return {
    id: uid(), ts: Date.now(), text: doc.textBetween(from, to, '\n\n'), slice: doc.slice(from, to).toJSON(),
    ...anchors(doc, from, to), section: sectionLabelAt(doc, from), parents: markIdsInRange(doc, from, to, 'prov'), restored: false, auto,
  }
}
export function cutRange(editor: any, project: Project, from: number, to: number) {
  const cut = makeCut(editor.state.doc, project, from, to, false)
  project.um?.stopCapturing()
  editor.view.dispatch(editor.state.tr.delete(from, to).setMeta('app', true))
  project.act(() => project.cuts.set(cut.id, cut))
  project.um?.stopCapturing()
  return cut
}
/** A manual edit that deletes an expansion's entire text is treated as a Cut. */
export function recordVanished(project: Project, before: any, after: any) {
  const had = markIdsInRange(before, 0, before.content.size, 'prov')
  if (!had.length) return
  const has = new Set(markIdsInRange(after, 0, after.content.size, 'prov'))
  const gone = had.filter(id => !has.has(id))
  if (!gone.length) return
  project.act(() => gone.forEach(id => {
    const r = markRange(before, 'prov', id)
    if (r) { const c = makeCut(before, project, r.from, r.to, true); project.cuts.set(c.id, c) }
  }))
}
function textIndex(doc: any) {
  let s = ''
  const pos: number[] = []
  doc.descendants((n: any, p: number) => {
    if (n.isTextblock) {
      const t = n.textBetween(0, n.content.size, undefined, '\n')
      for (let i = 0; i < t.length; i++) pos.push(p + 1 + i)
      s += t + '\n'; pos.push(p + 1 + t.length)
      return false
    }
  })
  return { s, pos }
}
/** Where a cut belongs now: 'original' (both anchors adjacent), 'near' (one survives) or 'manual'. */
export function locateCut(doc: any, cut: Cut): { how: 'original' | 'near' | 'manual'; pos?: number } {
  const { s, pos } = textIndex(doc), { before: b, after: a } = cut
  if (b && a) { const i = s.indexOf(b + a); if (i >= 0) return { how: 'original', pos: pos[i + b.length] } }
  if (!b && a && s.startsWith(a)) return { how: 'original', pos: pos[0] }
  if (b && !a && s.trimEnd().endsWith(b.trimEnd())) return { how: 'original', pos: pos[s.trimEnd().length] }
  if (b.trim().length > 8) { const i = s.indexOf(b); if (i >= 0) return { how: 'near', pos: pos[i + b.length] } }
  if (a.trim().length > 8) { const i = s.indexOf(a); if (i >= 0) return { how: 'near', pos: pos[i] } }
  return { how: 'manual' }
}
export function restoreCut(editor: any, project: Project, cutId: string, atPos?: number): 'original' | 'near' | 'manual' {
  const cut = project.cuts.get(cutId)
  if (!cut) return 'manual'
  const { doc, schema } = editor.state
  const loc = atPos != null ? { how: 'near' as const, pos: atPos } : locateCut(doc, cut)
  if (loc.pos == null) return 'manual'
  const strip = (j: any): any => ({ ...j, marks: j.marks?.filter((m: any) => m.type !== 'draft'), content: j.content?.map(strip) })
  const slice = Slice.fromJSON(schema, { ...cut.slice, content: cut.slice.content?.map(strip) })
  const tr = editor.state.tr.replaceRange(loc.pos, loc.pos, slice)
  const end = Math.min(tr.doc.content.size, loc.pos + (tr.doc.content.size - doc.content.size))
  try { tr.setSelection(TextSelection.between(tr.doc.resolve(loc.pos), tr.doc.resolve(end))) } catch {}
  project.um?.stopCapturing()
  editor.view.dispatch(tr.setMeta('app', true).scrollIntoView())
  project.act(() => project.cuts.set(cutId, { ...cut, restored: true }))
  project.um?.stopCapturing()
  return atPos != null ? 'original' : loc.how
}

// ---- Notes -------------------------------------------------------------------------------------
export function addNote(editor: any, project: Project, from: number, to: number, text: string, draftId?: string) {
  const id = uid(), quote = editor.state.doc.textBetween(from, to, ' ')
  editor.view.dispatch(editor.state.tr.addMark(from, to, editor.schema.marks.note.create({ id })).setMeta('addToHistory', false))
  project.doc.transact(() => project.notes.set(id, { id, text, quote, ts: Date.now(), ...(draftId ? { draftId } : {}) }), 'note')
  return id
}
export function deleteNote(editor: any, project: Project, id: string) {
  const r = editor && markRange(editor.state.doc, 'note', id)
  if (r) editor.view.dispatch(editor.state.tr.removeMark(r.from, r.to, editor.schema.marks.note.create({ id })).setMeta('addToHistory', false))
  project.doc.transact(() => project.notes.delete(id), 'note')
}

// ---- Structure ---------------------------------------------------------------------------------
export function insertBlock(editor: any, type: 'chapter' | 'sceneBreak') {
  const { state } = editor, { $from, $to, empty } = state.selection, schema = state.schema
  const tr = state.tr
  if (type === 'sceneBreak' && !empty) {           // mark the selected text as a scene
    tr.insert($to.after(1), schema.nodes.sceneBreak.create()).insert($from.before(1), schema.nodes.sceneBreak.create())
    editor.view.dispatch(tr); editor.commands.focus(); return
  }
  const node = schema.nodes[type].create(), par = $from.parent
  let pos: number
  if ($from.depth === 1 && par.type.name === 'paragraph' && par.content.size === 0) { pos = $from.before(1); tr.replaceWith(pos, $from.after(1), node) }
  else if ($from.depth === 1 && par.isTextblock && $from.parentOffset > 0 && $from.parentOffset < par.content.size) { tr.split($from.pos); pos = $from.pos + 1; tr.insert(pos, node) }
  else { pos = $from.depth >= 1 && $from.parentOffset === 0 && $from.depth === 1 ? $from.before(1) : $from.after(1); tr.insert(pos, node) }
  if (type === 'chapter') {
    if (pos + node.nodeSize >= tr.doc.content.size) tr.insert(pos + node.nodeSize, schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.create(tr.doc, pos + 1))
  } else {
    if (pos + 1 >= tr.doc.content.size) tr.insert(pos + 1, schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)))
  }
  editor.view.dispatch(tr.scrollIntoView()); editor.commands.focus()
}

export type Scene = { from: number; to: number; breakPos: number | null; label: string; words: number; depth: number }
export type ChapterInfo = { from: number; to: number; titlePos: number | null; title: string; number: number; words: number; depth: number; scenes: Scene[] }
export function outline(doc: any, depthOf: (id: string) => number): ChapterInfo[] {
  const chapters: ChapterInfo[] = []
  let ch: ChapterInfo | null = null, sc: Scene | null = null, n = 0
  let dsum = 0
  const closeScene = (at: number) => { if (sc) { sc.to = at; sc.depth = sc.words ? dsum / sc.words : 0 } dsum = 0 }
  const newScene = (from: number, breakPos: number | null, label: string) => { sc = { from, to: from, breakPos, label, words: 0, depth: 0 }; ch!.scenes.push(sc) }
  const newChapter = (from: number, titlePos: number | null, title: string) => {
    ch = { from, to: from, titlePos, title, number: titlePos == null ? 0 : ++n, words: 0, depth: 0, scenes: [] }; chapters.push(ch)
  }
  doc.forEach((node: any, pos: number) => {
    if (node.type.name === 'chapter') {
      closeScene(pos); if (ch) ch.to = pos
      newChapter(pos, pos, node.textContent); newScene(pos + node.nodeSize, null, '')
      return
    }
    if (!ch) { newChapter(pos, null, ''); newScene(pos, null, '') }
    if (node.type.name === 'sceneBreak') { closeScene(pos); newScene(pos, pos, node.attrs.label || ''); return }
    node.descendants((t: any) => {
      if (!t.isText) return
      const w = words(t.text), p = t.marks.find((m: any) => m.type.name === 'prov')
      sc!.words += w; dsum += w * (p ? depthOf(p.attrs.id) : 0)
    })
  })
  closeScene(doc.content.size); if (ch) (ch as ChapterInfo).to = doc.content.size
  chapters.forEach(c => {
    c.words = c.scenes.reduce((a, s) => a + s.words, 0)
    c.depth = c.words ? c.scenes.reduce((a, s) => a + s.depth * s.words, 0) / c.words : 0
  })
  return chapters.filter(c => c.titlePos != null || c.words > 0 || c.scenes.length > 1)
}
export function sectionLabelAt(doc: any, pos: number): string {
  const o = outline(doc, () => 0), c = o.find(c => pos >= c.from && pos <= c.to)
  if (!c) return ''
  const i = c.scenes.findIndex(s => pos >= s.from && pos <= s.to)
  const cl = c.titlePos == null ? 'Opening' : `Chapter ${c.number}${c.title ? ': ' + c.title : ''}`
  return c.scenes.length > 1 && i >= 0 ? `${cl} · ${c.scenes[i].label || 'Scene ' + (i + 1)}` : cl
}
/** Move a chapter (with its scenes, notes and history) before/after its neighbour. */
export function moveChapter(editor: any, chapters: ChapterInfo[], i: number, dir: -1 | 1) {
  const a = chapters[i], b = chapters[i + dir]
  if (!a || !b || a.titlePos == null || b.titlePos == null) return
  const { doc } = editor.state, slice = doc.slice(a.from, a.to), dest = dir < 0 ? b.from : b.to
  const tr = editor.state.tr.delete(a.from, a.to)
  tr.insert(tr.mapping.map(dest), slice.content)
  editor.view.dispatch(tr.setMeta('app', true))
}
/** Move a scene within its chapter. Its text, notes and expansion history travel with it. */
export function moveScene(editor: any, c: ChapterInfo, i: number, dir: -1 | 1) {
  const j = i + dir
  if (j < 0 || j >= c.scenes.length) return
  const { doc, schema } = editor.state
  const parts = c.scenes.map(s => ({ label: s.label, body: doc.slice(s.breakPos == null ? s.from : s.breakPos + 1, s.to).content }))
  ;[parts[i], parts[j]] = [parts[j], parts[i]]
  let frag = Fragment.empty
  parts.forEach((p, k) => { if (k > 0) frag = frag.append(Fragment.from(schema.nodes.sceneBreak.create({ label: p.label }))); frag = frag.append(p.body) })
  const from = c.scenes[0].from
  editor.view.dispatch(editor.state.tr.replaceWith(from, c.to, frag).setMeta('app', true))
}
export function jumpTo(editor: any, pos: number) {
  const p = Math.min(pos + 1, editor.state.doc.content.size)
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(p))))
  const dom = editor.view.domAtPos(p).node as any
  ;(dom.nodeType === 1 ? dom : dom.parentElement)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}
