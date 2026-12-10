import React, { useEffect, useMemo, useRef, useState } from 'react'
import * as Y from 'yjs'
import { useEditor, EditorContent } from '@tiptap/react'
import { ySyncPluginKey } from 'y-prosemirror'
import { baseExtensions, Collab } from './schema'
import { Project } from './store'
import * as ops from './ops'
import { Flake, cls, useTick, useDoc, useForce, toast, ask, confirmBox, copyText } from './ui'

const hold = (e: React.MouseEvent) => e.preventDefault()     // keep the editor selection when pressing a button
const when = (ts: number) => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const clip = (s: string, n = 180) => (s.length > n ? s.slice(0, n).trimEnd() + '…' : s)

export function FormatButtons({ editor, structure = true }: { editor: any; structure?: boolean }) {
  useTick(editor)
  if (!editor) return null
  const b = (label: React.ReactNode, title: string, on: boolean, run: () => void) =>
    <button className={cls('btn', on && 'on')} title={title} aria-label={title} aria-pressed={on} onMouseDown={hold} onClick={run}>{label}</button>
  return <>
    {b(<b>B</b>, 'Bold', editor.isActive('bold'), () => editor.chain().focus().toggleBold().run())}
    {b(<i style={{ fontFamily: 'var(--serif)' }}>I</i>, 'Italic', editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run())}
    {b('Heading', 'Heading', editor.isActive('heading'), () => editor.chain().focus().toggleHeading({ level: 2 }).run())}
    {b('Quote', 'Block quote', editor.isActive('blockquote'), () => editor.chain().focus().toggleBlockquote().run())}
    {structure && <>
      <span className="sep" />
      {b('Chapter', 'Start a chapter here', false, () => ops.insertBlock(editor, 'chapter'))}
      {b('Scene break', 'Insert a scene break (or mark the selection as a scene)', false, () => ops.insertBlock(editor, 'sceneBreak'))}
    </>}
  </>
}

// ---- Outline and depth map ---------------------------------------------------------------------
const depthClass = (d: number) => 'd' + Math.min(4, Math.round(d))
const depthLabel = (d: number) => (d < 0.25 ? 'synopsis' : 'depth ' + d.toFixed(1))
export function Outline({ editor, project, heat, setHeat, onPick }: { editor: any; project: Project; heat: boolean; setHeat: (b: boolean) => void; onPick?: () => void }) {
  const [chapters, setChapters] = useState<ops.ChapterInfo[]>([])
  const [folded, setFolded] = useState<Record<number, boolean>>({})
  useEffect(() => {
    if (!editor) return
    let t: any
    const calc = () => setChapters(ops.outline(editor.state.doc, project.depthOf))
    const f = () => { clearTimeout(t); t = setTimeout(calc, 200) }
    calc(); editor.on('update', f); project.events.observe(f)
    return () => { clearTimeout(t); editor.off('update', f); project.events.unobserve(f) }
  }, [editor, project])
  const total = chapters.reduce((a, c) => a + c.words, 0)
  const go = (pos: number) => { ops.jumpTo(editor, pos); onPick?.() }
  const rename = async (s: ops.Scene) => {
    const label = await ask({ title: 'Scene label', body: 'A working label for the outline. Readers only see a scene break.', initial: s.label, ok: 'Save', placeholder: 'e.g. The drive north' })
    if (label != null && s.breakPos != null) editor.view.dispatch(editor.state.tr.setNodeMarkup(s.breakPos, null, { label }))
  }
  return (
    <div>
      <div className="panel-head">
        {onPick ? <span className="grow" /> : <h2 className="grow">Outline</h2>}
        <span className="muted small">{total.toLocaleString()} words</span>
      </div>
      <label className="check small"><input type="checkbox" checked={heat} onChange={e => setHeat(e.target.checked)} /> Depth map in the manuscript</label>
      <div className="legend"><span className="dot" /> synopsis <span className="dot d1" /><span className="dot d2" /><span className="dot d3" /><span className="dot d4" /> fully drafted</div>
      {!chapters.length && <p className="muted">Your chapters and scenes will appear here. Add them whenever they become useful.</p>}
      {chapters.map((c, i) => (
        <div className="ol-ch" key={i}>
          {i > 0 && <div className="ol-div" />}
          <div className="ol-row">
            {c.scenes.length > 1
              ? <button className="btn small" aria-label={folded[i] ? 'Unfold scenes' : 'Fold scenes'} title={folded[i] ? 'Unfold' : 'Fold'} onClick={() => setFolded({ ...folded, [i]: !folded[i] })}>{folded[i] ? '▸' : '▾'}</button>
              : <span className={cls('dot', depthClass(c.depth))} style={{ margin: '0 9px' }} />}
            <button className="t" onClick={() => go(c.from)}>{c.titlePos == null ? 'Opening' : `${c.number}. ${c.title || 'Chapter ' + c.number}`}</button>
            <span className="meta">{c.words.toLocaleString()} · {depthLabel(c.depth)}</span>
            {c.titlePos != null && <span className="mv">
              <button className="btn small" aria-label="Move chapter up" title="Move chapter up" disabled={!chapters[i - 1] || chapters[i - 1].titlePos == null} onClick={() => ops.moveChapter(editor, chapters, i, -1)}>↑</button>
              <button className="btn small" aria-label="Move chapter down" title="Move chapter down" disabled={!chapters[i + 1]} onClick={() => ops.moveChapter(editor, chapters, i, 1)}>↓</button>
            </span>}
          </div>
          {c.scenes.length > 1 && !folded[i] && c.scenes.map((s, k) => (
            <div className="ol-row scene" key={k}>
              <span className={cls('dot', depthClass(s.depth))} />
              <button className="t" onClick={() => go(s.from)}>{s.label || 'Scene ' + (k + 1)}</button>
              <span className="meta">{s.words.toLocaleString()}</span>
              <span className="mv">
                {s.breakPos != null && <button className="btn small" title="Rename scene" onClick={() => rename(s)}>Label</button>}
                <button className="btn small" aria-label="Move scene up" title="Move scene up" disabled={k === 0} onClick={() => ops.moveScene(editor, c, k, -1)}>↑</button>
                <button className="btn small" aria-label="Move scene down" title="Move scene down" disabled={k === c.scenes.length - 1} onClick={() => ops.moveScene(editor, c, k, 1)}>↓</button>
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// ---- Notes -------------------------------------------------------------------------------------
export function Notebook({ project }: { project: Project }) {
  const editor = useEditor({
    extensions: [...baseExtensions(false), Collab.configure({
      fragment: project.notebook,
      makeUndoManager: () => new Y.UndoManager(project.notebook, { trackedOrigins: new Set<any>([ySyncPluginKey]), captureTransaction: (tr: any) => tr.meta.get('addToHistory') !== false }),
    })],
    editorProps: { attributes: { class: 'page-text notebook', 'aria-label': 'Story notes' } },
    shouldRerenderOnTransaction: false,
  }, [project])
  return <div className="card" style={{ minHeight: 160, fontSize: 14 }}><EditorContent editor={editor} /></div>
}
function NoteCard({ note, project, editor, children }: { note: any; project: Project; editor: any; children?: React.ReactNode }) {
  const edit = async () => {
    const text = await ask({ title: 'Edit note', initial: note.text, multiline: true, ok: 'Save' })
    if (text) project.doc.transact(() => project.notes.set(note.id, { ...project.notes.get(note.id)!, text }), 'note')
  }
  const del = async () => { if (await confirmBox({ title: 'Delete this note?', body: note.text, ok: 'Delete', danger: true })) ops.deleteNote(editor, project, note.id) }
  return (
    <div className="card">
      <div className="quote">{clip(note.quote, 140)}</div>
      <div style={{ whiteSpace: 'pre-wrap' }}>{note.text}</div>
      <div className="acts">{children}<button className="btn small" onClick={edit}>Edit</button><button className="btn small danger" onClick={del}>Delete</button></div>
    </div>
  )
}
export function NotesPanel({ editor, project, onShowSource, onPick }: { editor: any; project: Project; onShowSource: (eventId: string) => void; onPick?: () => void }) {
  const [tab, setTab] = useState<'passage' | 'story'>('passage')
  useDoc(project.doc); useTick(editor)
  const all = Array.from(project.notes.values())
  const placed = all.map(n => ({ n, r: ops.markRange(editor.state.doc, 'note', n.id) }))
  const here = placed.filter(x => x.r).sort((a, b) => a.r!.from - b.r!.from), away = placed.filter(x => !x.r)
  return (
    <div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'passage'} className={cls('btn', tab === 'passage' && 'on')} onClick={() => setTab('passage')}>Passage notes</button>
        <button role="tab" aria-selected={tab === 'story'} className={cls('btn', tab === 'story' && 'on')} onClick={() => setTab('story')}>Story notes</button>
      </div>
      {tab === 'story' ? <>
        <p className="muted small">A notebook for timelines, character details, worldbuilding and open questions.</p>
        <Notebook project={project} />
      </> : <>
        {!all.length && <div className="card muted"><Flake className="empty-flake" /> No passage notes yet. Select text in the manuscript and choose <b>Note</b>, or use <b>Add note</b> while expanding.</div>}
        {here.map(({ n, r }) => <NoteCard key={n.id} note={n} project={project} editor={editor}><button className="btn small" onClick={() => { ops.jumpTo(editor, r!.from - 1); onPick?.() }}>Go to passage</button></NoteCard>)}
        {!!away.length && <p className="muted small" style={{ margin: '14px 4px 6px' }}>On earlier or unapplied text</p>}
        {away.map(({ n }) => <NoteCard key={n.id} note={n} project={project} editor={editor}>
          {n.sourceOf && project.eventMap().has(n.sourceOf) ? <button className="btn small" onClick={() => onShowSource(n.sourceOf!)}>Show where it led</button> : n.draftId ? <span className="tag">in a draft</span> : null}
        </NoteCard>)}
      </>}
    </div>
  )
}

// ---- Cuts --------------------------------------------------------------------------------------
export function CutsPanel({ editor, project, onPlace }: { editor: any; project: Project; onPlace: (cutId: string) => void }) {
  const [q, setQ] = useState(''), [section, setSection] = useState(''), [showRestored, setShowRestored] = useState(false)
  useDoc(project.doc)
  const all = Array.from(project.cuts.values()).sort((a, b) => b.ts - a.ts)
  const sections = Array.from(new Set(all.map(c => c.section).filter(Boolean)))
  const list = all.filter(c => (showRestored || !c.restored) && (!section || c.section === section) && (!q || c.text.toLowerCase().includes(q.toLowerCase())))
  const restore = (id: string) => {
    const how = ops.restoreCut(editor, project, id)
    if (how === 'original') toast('Restored to its original place.')
    else if (how === 'near') toast('Restored beside the surviving text. It’s selected so you can review it.')
    else onPlace(id)
  }
  return (
    <div>
      <input type="search" placeholder="Search cut text" value={q} onChange={e => setQ(e.target.value)} aria-label="Search cuts" />
      <div style={{ display: 'flex', gap: 8, margin: '8px 0', alignItems: 'center' }}>
        <select value={section} onChange={e => setSection(e.target.value)} aria-label="Filter by chapter or scene">
          <option value="">All chapters and scenes</option>{sections.map(s => <option key={s}>{s}</option>)}
        </select>
      </div>
      <label className="check small"><input type="checkbox" checked={showRestored} onChange={e => setShowRestored(e.target.checked)} /> Show restored cuts</label>
      {!list.length && <div className="card muted"><Flake className="empty-flake" /> {all.length ? 'No cuts match.' : 'Nothing has been cut. Anything you cut stays here, recoverable, with its notes and history.'}</div>}
      {list.map(c => (
        <div className="card" key={c.id}>
          <div className="small muted">{c.section || 'Manuscript'} · {when(c.ts)} · {ops.words(c.text)} words {c.restored && <span className="tag">restored</span>}</div>
          <div className="quote">{clip(c.text, 320)}</div>
          <div className="acts">
            <button className="btn small fill" onClick={() => restore(c.id)}>Restore</button>
            <button className="btn small" onClick={() => copyText(c.text)}>Copy</button>
          </div>
        </div>
      ))}
    </div>
  )
}

// ---- Return to source --------------------------------------------------------------------------
const kindLabel: Record<string, string> = { apply: 'before the expansion', shorten: 'the longer version', 'restore-version': 'the version this replaced' }
export function SourcePanel({ editor, project, pinned, onShorten }: { editor: any; project: Project; pinned: string | null; onShorten: (from: number, to: number) => void }) {
  useTick(editor); useDoc(project.doc)
  const last = useRef<string | null>(null)
  const at = ops.provAt(editor.state) || pinned
  if (at) last.current = at
  const id = at || last.current
  const ev = id ? project.eventMap().get(id) : null
  if (!ev) return <div className="card muted"><Flake className="empty-flake" /> Put the cursor in expanded text to see what it grew from, one step at a time, back to the synopsis.</div>
  const r = ops.markRange(editor.state.doc, 'prov', ev.id) || ops.rangeOfEvent(editor.state.doc, project, ev.id)
  const steps = ops.chain(project, ev.id)
  return (
    <div>
      <div className="card">
        <div className="small muted">In the manuscript now · depth {ev.depth}</div>
        <div className="quote">{r ? clip(editor.state.doc.textBetween(r.from, r.to, '\n\n'), 400) : <i>This text is no longer in the manuscript.</i>}</div>
        {r && <div className="acts">
          <button className="btn small" onClick={() => ops.jumpTo(editor, r.from - 1)}>Go to passage</button>
          <button className="btn small" onClick={() => onShorten(r.from, r.to)}>Write a shorter version</button>
        </div>}
      </div>
      {steps.map(({ ev: e, level }) => {
        const notes = ops.marksInJSON(e.source, 'note').map(n => project.notes.get(n)).filter(Boolean)
        const root = !e.parents.length
        return (
          <div className="card" key={e.id} style={{ marginLeft: Math.min(level - 1, 3) * 10 }}>
            <div className="small muted">{level} step{level > 1 ? 's' : ''} back · {kindLabel[e.type]} · {when(e.ts)} {root && e.sourceDepth === 0 && <span className="tag">synopsis</span>}</div>
            <div className="quote">{clip(e.sourceText, 600)}</div>
            {notes.map((n: any) => <div key={n.id} className="small" style={{ margin: '4px 2px' }}><b>Note:</b> {n.text}</div>)}
            <div className="acts">
              <button className="btn small fill" disabled={!ops.rangeOfEvent(editor.state.doc, project, e.id)} onClick={() => { if (ops.useVersion(editor, project, e.id)) toast('This version is back in the manuscript. The longer writing is kept one step back.') }}>Use this version</button>
              <button className="btn small" onClick={() => copyText(e.sourceText)}>Copy</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ---- Write panel -------------------------------------------------------------------------------
export function WritePanel({ project, editor, draftId, onClose, onApplied }: { project: Project; editor: any; draftId: string; onClose: () => void; onApplied: (eventId: string) => void }) {
  const d0 = useMemo(() => project.drafts.get(draftId), [draftId])
  const latest = useRef<any>(d0?.content || null), timer = useRef<any>(null)
  const [empty, setEmpty] = useState(ops.draftIsEmpty(d0?.content))
  const [notebook, setNotebook] = useState(false)
  const force = useForce()
  useTick(editor); useDoc(project.doc)
  const draft = useEditor({
    extensions: baseExtensions(true), content: d0?.content || '', autofocus: 'end',
    editorProps: { attributes: { class: 'page-text', 'aria-label': 'Draft' } },
    onUpdate({ editor: e }) {
      latest.current = e.getJSON(); setEmpty(ops.draftIsEmpty(latest.current))
      clearTimeout(timer.current); timer.current = setTimeout(() => ops.saveDraft(project, draftId, latest.current), 500)
    },
    onSelectionUpdate: force, shouldRerenderOnTransaction: false,
  }, [draftId])
  useEffect(() => { const t = setTimeout(() => draft?.commands.focus('end'), 80); return () => clearTimeout(t) }, [draft])
  useEffect(() => () => {           // closing keeps the draft; an empty draft releases its source
    clearTimeout(timer.current); ops.saveDraft(project, draftId, latest.current); ops.releaseDraftIfEmpty(editor, project, draftId)
  }, [])
  const shorten = d0?.kind === 'shorten'
  const r = ops.markRange(editor.state.doc, 'draft', draftId)
  const source = r ? editor.state.doc.textBetween(r.from, r.to, '\n\n') : ''
  const notes = r ? ops.markIdsInRange(editor.state.doc, r.from, r.to, 'note').map(n => project.notes.get(n)).filter(Boolean) : []
  const noteSource = async () => {
    const text = await ask({ title: 'Note on this passage', body: clip(source, 160), multiline: true, ok: 'Save note', placeholder: 'e.g. Could Eli start to shift here?' })
    if (text && r) { ops.addNote(editor, project, r.from, r.to, text); toast('Note saved with the source passage.') }
  }
  const noteDraft = async () => {
    const { from, to, empty: none } = draft!.state.selection
    if (none) { toast('Select some text in your draft first.'); return }
    const text = await ask({ title: 'Note on this draft text', multiline: true, ok: 'Save note' })
    if (text) ops.addNote(draft, project, from, to, text, draftId)
  }
  const apply = () => {
    if (!draft) return
    clearTimeout(timer.current)
    const id = ops.applyDraft(editor, project, draftId, draft.getJSON())
    if (id) onApplied(id); else toast('The source passage is no longer in the manuscript. Your draft is still here to copy.')
  }
  return (
    <section className="write" aria-label="Write panel">
      <style>{`.manuscript [data-draft="${draftId}"]{background:var(--ice);box-shadow:0 0 0 2px var(--ice)}`}</style>
      <div className="write-head">
        <h2 className="grow">{shorten ? 'Write a shorter version' : 'Expand'}</h2>
        <button className="btn" onClick={onClose} title="Close and keep this draft for later">Close</button>
        <button className="btn primary" disabled={empty || !r} onClick={apply}><Flake size={16} />{shorten ? 'Use shorter version' : 'Apply expansion'}</button>
      </div>
      <div className="source">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="small muted grow">{shorten ? 'The longer version (kept for reference)' : 'Source'}</span>
          <button className="btn small" onClick={noteSource} disabled={!r}>Add note</button>
          <button className={cls('btn small', notebook && 'on')} onClick={() => setNotebook(!notebook)}>Story notes</button>
        </div>
        {r ? <div className="source-text">{source.split('\n\n').map((p: string, i: number) => <p key={i}>{p}</p>)}</div>
          : <div className="source-text muted">The source passage was removed from the manuscript.</div>}
        {notes.map((n: any) => <div key={n.id} className="small" style={{ margin: '4px 2px' }}><b>Note:</b> {n.text}</div>)}
      </div>
      {notebook && <div className="notebook-box"><Notebook project={project} /></div>}
      <div className="toolbar">
        <FormatButtons editor={draft} />
        <span className="sep" />
        <button className="btn" onMouseDown={hold} onClick={noteDraft}>Add note</button>
        <span className="grow" />
        <span className="small muted">{ops.words(draft?.getText() || '')} words · source {ops.words(source)}</span>
      </div>
      <div className="draft-wrap" onClick={e => { if (e.target === e.currentTarget) draft?.commands.focus('end') }}>
        <EditorContent editor={draft} />
        {empty && <div className="empty-hint" style={{ top: 28 }}>{shorten ? 'Write the shorter version here.' : 'Write the fuller version here. It replaces exactly the source text when you apply it.'}</div>}
      </div>
    </section>
  )
}
