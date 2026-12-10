import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { ySyncPluginKey } from 'y-prosemirror'
import { baseExtensions, Collab, IceUI, iceKey } from './schema'
import { Project, openProject, createProject, listProjects, touchProject, exampleProject, kv, wait } from './store'
import * as ops from './ops'
import { SyncManager, listCloudProjects } from './sync'
import { Flake, Loader, Toasts, DialogHost, Menu, cls, toast, ask, useTick, useDoc, useMedia, useVisualViewport, useForce, copyText } from './ui'
import { FormatButtons, Outline, NotesPanel, CutsPanel, SourcePanel, WritePanel } from './panels'
import { ProjectsDialog, ExportDialog, SyncDialog, SettingsDialog, Settings, defaultSettings } from './dialogs'

const hold = (e: React.MouseEvent) => e.preventDefault()

export default function App() {
  const [project, setProject] = useState<Project | null>(null)
  const [settings, setS] = useState<Settings>({ ...defaultSettings, ...kv.get('ei.settings', {}) })
  const setSettings = (s: Settings) => { setS(s); kv.set('ei.settings', s) }
  useVisualViewport()
  const open = useCallback(async (id: string) => { kv.set('ei.current', id); setProject(await openProject(id)) }, [])
  useEffect(() => {
    (async () => {
      const list = listProjects(), cur = kv.get('ei.current', '')
      if (list.length) return open(list.some(p => p.id === cur) ? cur : list[0].id)
      // First run on this device: pick up projects already synced to this account, else open a worked example.
      const remote = await Promise.race([listCloudProjects(), wait(3500).then(() => [] as any[])])
      if (remote.length) {
        remote.sort((a, b) => a.updated - b.updated).forEach(r => touchProject({ ...r, updated: r.updated || Date.now() }))
        setSettings({ ...settings, tips: false })
        return open(remote[remote.length - 1].id)
      }
      open((await createProject(exampleProject())).id)
    })()
  }, [])
  if (!project) return <Loader label="Opening your project" />
  return <Workspace key={project.id} project={project} open={open} settings={settings} setSettings={setSettings} />
}

type Panel = null | 'outline' | 'notes' | 'cuts' | 'source'

function Workspace({ project, open, settings, setSettings }: { project: Project; open: (id: string) => void; settings: Settings; setSettings: (s: Settings) => void }) {
  const mobile = useMedia('(max-width: 860px)')
  const [view, setView] = useState<'write' | 'read'>('write')
  const [draftId, setDraftId] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [dialog, setDialog] = useState<null | 'projects' | 'export' | 'sync' | 'settings'>(null)
  const [heat, setHeat] = useState(false), [mode, setMode] = useState(false)
  const [shimmer, setShimmer] = useState<string | null>(null)
  const [placing, setPlacing] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const [syncRev, setSyncRev] = useState(0)
  const sync = useMemo(() => new SyncManager(), [])
  const h = useRef<any>({})
  const force = useForce()

  const editor = useEditor({
    extensions: [
      ...baseExtensions(false),
      Collab.configure({ fragment: project.frag, makeUndoManager: project.makeUndoManager }),
      IceUI.configure({ depthOf: project.depthOf, onExpand: (f: number, t: number) => h.current.expand(f, t), onExpandCurrent: () => h.current.expandCurrent(), flags: () => h.current.flags() }),
    ],
    editorProps: { attributes: { class: 'page-text', 'aria-label': 'Manuscript' } },
    onTransaction({ transaction: tr }) {
      // A manual edit that removes an expansion's whole text is kept as a Cut (spec §3).
      if (tr.docChanged && !tr.getMeta('app') && !tr.getMeta(ySyncPluginKey) && tr.steps.some((s: any) => s.to > s.from)) ops.recordVanished(project, tr.before, tr.doc)
    },
    shouldRerenderOnTransaction: false,
  }, [project])

  useEffect(() => { sync.start(project); return () => sync.stop() }, [project, syncRev])
  useEffect(() => sync.subscribe(force), [sync])
  useDoc(project.doc, 600)
  useEffect(() => { touchProject({ id: project.id, title: project.title, updated: Date.now() }); document.title = project.title + ' · ExpandingIce' })
  useEffect(() => { editor?.setEditable(view === 'write') }, [editor, view])
  useEffect(() => { editor?.view.dispatch(editor.state.tr.setMeta(iceKey, { heat, mode: mode && view === 'write' }).setMeta('addToHistory', false)) }, [editor, heat, mode, view])
  useEffect(() => { if (!shimmer) return; const t = setTimeout(() => setShimmer(null), 1000); return () => clearTimeout(t) }, [shimmer])

  const expand = (from: number, to: number, kind: 'expand' | 'shorten' = 'expand') => {
    if (!editor || view !== 'write') return
    const id = ops.openDraft(editor, project, from, to, kind)
    if (!id) { toast('Select some text, or put the cursor in a sentence, then choose Expand.'); return }
    setPanel(null); setDraftId(id)
  }
  const expandCurrent = (kind: 'expand' | 'shorten' = 'expand') => {
    const r = editor && ops.currentRange(editor)
    if (!r) { toast('Write a sentence first, then put the cursor in it and choose Expand.'); return }
    expand(r.from, r.to, kind)
  }
  h.current = { expand, expandCurrent, flags: () => ({ modDbl: settings.modDbl }) }

  const noteSelection = async () => {
    const { from, to, empty } = editor!.state.selection
    if (empty) { toast('Select the text your note is about.'); return }
    const text = await ask({ title: 'Passage note', body: editor!.state.doc.textBetween(from, to, ' ').slice(0, 160), multiline: true, ok: 'Save note', placeholder: 'e.g. Could Eli start to shift here?' })
    if (text) { ops.addNote(editor, project, from, to, text); toast('Note added.') }
  }
  const cutSelection = () => {
    const { from, to, empty } = editor!.state.selection
    if (empty) return
    ops.cutRange(editor, project, from, to); toast('Cut. It’s kept in Cuts, and Undo brings it straight back.')
  }
  const showSource = (eventId: string) => {
    const r = editor && ops.rangeOfEvent(editor.state.doc, project, eventId)
    if (r) ops.jumpTo(editor, r.from)
    setPinned(eventId); setDraftId(null); setPanel('source')
  }
  const togglePanel = (p: Panel) => { setPinned(null); setDraftId(null); setPanel(panel === p ? null : p) }
  const startPlacing = (id: string) => { setPlacing(id); if (mobile) setPanel(null) }
  const place = () => {
    if (!placing || !editor) return
    ops.restoreCut(editor, project, placing, editor.state.selection.from); setPlacing(null); toast('Restored where you placed it.')
  }
  const undo = () => project.um?.undo(), redo = () => project.um?.redo()

  useEffect(() => { (window as any).expandingIce = { editor, project, ops } }, [editor, project])
  if (!editor) return <Loader label="Opening your project" />
  const s = sync.summary()
  const status = s.state === 'idle'
    ? (project.persisted ? { c: '', t: 'Saved on this device' } : { c: 'warn', t: 'Not saved. Export to keep' })
    : { c: s.state, t: ({ synced: 'Synced', syncing: 'Syncing…', connecting: 'Connecting…', offline: 'Sync offline', error: 'Sync problem' } as any)[s.state] }
  const writing = view === 'write'
  const more = (close: () => void) => {
    const item = (label: string, run: () => void, on?: boolean) => <button className={cls('btn', on && 'on')} role="menuitem" onClick={() => { close(); run() }}>{label}</button>
    return <>
      {mobile && item(writing ? 'Read' : 'Back to writing', () => { setDraftId(null); setPanel(null); setView(writing ? 'read' : 'write') })}
      {mobile && writing && item('Source and history', () => togglePanel('source'))}
      {mobile && writing && item('Cuts', () => togglePanel('cuts'))}
      {item('Depth map', () => setHeat(!heat), heat)}
      {!mobile && writing && item('Expand mode (click a sentence)', () => setMode(!mode), mode)}
      {item('Projects', () => setDialog('projects'))}
      {item('Export', () => setDialog('export'))}
      {item('Sync and storage', () => setDialog('sync'))}
      {item('Settings', () => setDialog('settings'))}
    </>
  }
  const expandBtn = <button className="btn primary" onMouseDown={hold} onClick={() => expandCurrent()} title="Expand the selection, or the sentence at the cursor (Ctrl/Cmd + E)"><Flake size={16} />Expand</button>
  const panelTitle: Record<string, string> = { notes: 'Notes', cuts: 'Cuts', source: 'Source and history', outline: 'Outline' }

  return (
    <div className={cls('app', mobile && 'mobile', draftId && 'writing', !writing && 'reading', !settings.flakes && 'no-flakes', settings.sans && 'sans')}>
      {shimmer && <style>{`[data-prov="${shimmer}"]{animation:frost .9s ease-out}`}</style>}
      <Flake size={300} className="deco a" /><Flake size={190} className="deco b" />

      <header className="topbar">
        {mobile && writing && <button className="btn" onClick={() => togglePanel('outline')}>Outline</button>}
        <button className="btn brand" onClick={() => setDialog('projects')} title="Projects"><Flake size={20} /><span>{project.title}</span></button>
        {!mobile && writing && <>
          <span className="sep" />
          <button className="btn" onClick={undo} title="Undo (Ctrl/Cmd + Z)">Undo</button>
          <button className="btn" onClick={redo} title="Redo">Redo</button>
          <span className="sep" />
          <FormatButtons editor={editor} />
          <span className="sep" />
          {expandBtn}
        </>}
        <span className="grow" />
        {!mobile && <button className={cls('btn status', status.c)} onClick={() => setDialog('sync')} title="Sync and storage"><span><i />{status.t}</span></button>}
        {!mobile && <>
          <button className={cls('btn', !writing && 'on')} onClick={() => { setDraftId(null); setPanel(null); setView(writing ? 'read' : 'write') }}>{writing ? 'Read' : 'Back to writing'}</button>
          {writing && <>
            <button className={cls('btn', panel === 'source' && 'on')} onClick={() => togglePanel('source')}>Source</button>
            <button className={cls('btn', panel === 'notes' && 'on')} onClick={() => togglePanel('notes')}>Notes</button>
            <button className={cls('btn', panel === 'cuts' && 'on')} onClick={() => togglePanel('cuts')}>Cuts</button>
          </>}
        </>}
        {mobile && !writing && <button className="btn on" onClick={() => setView('write')}>Back to writing</button>}
        <Menu label="More">{more}</Menu>
      </header>

      <div className="body">
        {!mobile && writing && !draftId && <aside className="side" aria-label="Outline"><Outline editor={editor} project={project} heat={heat} setHeat={setHeat} /></aside>}
        <main className="manuscript" onClick={e => { if (e.target === e.currentTarget && writing) editor.commands.focus('end') }}>
          <div className="page">
            <EditorContent editor={editor} />
            <EmptyHint editor={editor} />
          </div>
        </main>
        {draftId && <WritePanel key={draftId} project={project} editor={editor} draftId={draftId} onClose={() => setDraftId(null)} onApplied={id => { setDraftId(null); setShimmer(id) }} />}
        {!draftId && panel && (panel !== 'outline' || mobile) && (
          <aside className="side right" aria-label={panelTitle[panel]}>
            <div className="panel-head"><h2 className="grow">{panelTitle[panel]}</h2><button className="btn small" onClick={() => setPanel(null)}>Close</button></div>
            {panel === 'outline' && <Outline editor={editor} project={project} heat={heat} setHeat={setHeat} onPick={() => setPanel(null)} />}
            {panel === 'notes' && <NotesPanel editor={editor} project={project} onShowSource={showSource} onPick={() => mobile && setPanel(null)} />}
            {panel === 'cuts' && <CutsPanel editor={editor} project={project} onPlace={startPlacing} />}
            {panel === 'source' && <SourcePanel editor={editor} project={project} pinned={pinned} onShorten={(f, t) => expand(f, t, 'shorten')} />}
          </aside>
        )}
      </div>

      {mobile && writing && !draftId && (
        <nav className="bottombar" aria-label="Writing tools">
          <button className="btn" onMouseDown={hold} onClick={undo}>Undo</button>
          <Menu label="Format">{() => <div className="toolbar" style={{ flexDirection: 'column', alignItems: 'stretch' }}><FormatButtons editor={editor} /><button className="btn" onClick={redo}>Redo</button></div>}</Menu>
          <button className="btn" onClick={() => togglePanel('notes')}>Notes</button>
          {expandBtn}
        </nav>
      )}

      {writing && <SelectionMenu editor={editor} mobile={mobile} hidden={!!draftId && mobile || !!placing}
        onExpand={() => expandCurrent()} onShorten={() => expandCurrent('shorten')} onNote={noteSelection} onCut={cutSelection} />}
      {writing && !mobile && !draftId && <Gutter editor={editor} onExpand={() => expandCurrent()} />}
      {placing && (
        <div className="placebar" role="dialog" aria-label="Restore">
          <span className="grow"><b>Restore:</b> the text around this cut has changed. Put the cursor where it belongs.</span>
          <button className="btn primary" onMouseDown={hold} onClick={place}>Place here</button>
          <button className="btn fill" onClick={() => copyText(project.cuts.get(placing)?.text || '')}>Copy</button>
          <button className="btn" onClick={() => setPlacing(null)}>Cancel</button>
        </div>
      )}
      {settings.tips && writing && !draftId && !panel && !dialog && <Tips onDone={() => setSettings({ ...settings, tips: false })} />}
      {dialog === 'projects' && <ProjectsDialog current={project} onOpen={id => { setDialog(null); open(id) }} onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog project={project} editor={editor} settings={settings} setSettings={setSettings} onClose={() => setDialog(null)} />}
      {dialog === 'sync' && <SyncDialog project={project} sync={sync} restart={() => setSyncRev(x => x + 1)} onOpen={id => { setDialog(null); open(id) }} onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog settings={settings} setSettings={setSettings} onClose={() => setDialog(null)} />}
      <DialogHost /><Toasts />
    </div>
  )
}

function EmptyHint({ editor }: { editor: any }) {
  useTick(editor)
  if (!editor.isEmpty) return null
  return <div className="empty-hint"><Flake size={34} className="empty-flake" />Start with your synopsis. A sentence for each beat of the story is plenty. You’ll grow each one later.</div>
}

function Tips({ onDone }: { onDone: () => void }) {
  return (
    <div className="tips" role="note">
      <b>How ExpandingIce works</b>
      <ol>
        <li><b>Write</b> your synopsis, a sentence per story beat.</li>
        <li><b>Select</b> a sentence (or just put the cursor in it) and choose <b>Expand</b>.</li>
        <li>Write the fuller version, then <b>Apply expansion</b>. The original stays one step back under <b>Source</b>.</li>
      </ol>
      <div style={{ textAlign: 'right' }}><button className="btn fill" onClick={onDone}>Got it</button></div>
    </div>
  )
}

/** Explicit entry points on a selection: Expand, Shorten, Note, Cut. */
function SelectionMenu({ editor, mobile, hidden, onExpand, onShorten, onNote, onCut }: any) {
  useTick(editor)
  const force = useForce()
  const [down, setDown] = useState(false)
  useEffect(() => {
    const d = (e: MouseEvent) => { if (!(e.target as Element).closest?.('.selmenu')) setDown(true) }, u = () => setTimeout(() => setDown(false), 0)
    document.addEventListener('mousedown', d); document.addEventListener('mouseup', u)
    document.addEventListener('scroll', force, true); window.addEventListener('resize', force)
    return () => { document.removeEventListener('mousedown', d); document.removeEventListener('mouseup', u); document.removeEventListener('scroll', force, true); window.removeEventListener('resize', force) }
  }, [])
  const { from, to, empty } = editor.state.selection
  if (hidden || empty || !editor.isFocused || (down && !mobile) || !editor.state.doc.textBetween(from, to, ' ').trim()) return null
  let style: React.CSSProperties = {}
  if (!mobile) {
    try {
      const a = editor.view.coordsAtPos(from), b = editor.view.coordsAtPos(to)
      const top = a.top - 54 < 56 ? b.bottom + 10 : a.top - 54
      style = { top, left: Math.max(8, Math.min(window.innerWidth - 330, (a.left + b.left) / 2 - 150)) }
    } catch { return null }
  }
  return (
    <div className="selmenu" style={style} role="toolbar" aria-label="Selection" onMouseDown={hold}>
      <button className="btn primary" onClick={onExpand}><Flake size={16} />Expand</button>
      <button className="btn" onClick={onShorten} title="Use a shorter version of this passage">Shorten</button>
      <button className="btn" onClick={onNote}>Note</button>
      <button className="btn danger" onClick={onCut}>Cut</button>
    </div>
  )
}

/** Margin icon beside the sentence at the cursor. */
function Gutter({ editor, onExpand }: { editor: any; onExpand: () => void }) {
  useTick(editor)
  const force = useForce()
  useEffect(() => { document.addEventListener('scroll', force, true); window.addEventListener('resize', force); return () => { document.removeEventListener('scroll', force, true); window.removeEventListener('resize', force) } }, [])
  if (!editor.isFocused || !ops.currentRange(editor)) return null
  try {
    const c = editor.view.coordsAtPos(editor.state.selection.head)
    const page = (editor.view.dom as HTMLElement).getBoundingClientRect(), box = (editor.view.dom.closest('.manuscript') as HTMLElement).getBoundingClientRect()
    if (c.top < box.top + 4 || c.top > box.bottom - 30 || page.left - 48 < box.left) return null
    return <button className="btn gutter" style={{ top: c.top - 7, left: page.left - 50 }} onMouseDown={hold} onClick={onExpand} title="Expand this sentence" aria-label="Expand this sentence"><Flake size={18} /></button>
  } catch { return null }
}
