import React, { useEffect, useRef, useState } from 'react'
import { Project, listProjects, createProject, forgetProject, touchProject, openProject, exampleProject, kv, ProjectInfo } from './store'
import { toMarkdown, toDocx, toArchive, importArchive, saveFile, safeName } from './exporters'
import { SyncManager, syncConfig, cloud, listCloudProjects } from './sync'
import { Modal, Flake, toast, ask, confirmBox, copyText, cls } from './ui'

export type Settings = { sans: boolean; flakes: boolean; modDbl: boolean; smf: boolean; tips: boolean }
export const defaultSettings: Settings = { sans: false, flakes: true, modDbl: true, smf: true, tips: true }

function ImportButton({ onDone, label = 'Import archive' }: { onDone: (p: Project, merged: boolean) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const pick = async (f?: File) => {
    if (!f) return
    setBusy(true)
    try { const { project, merged } = await importArchive(await f.text()); onDone(project, merged) }
    catch (e: any) { toast(e.message || 'Could not import that file.') }
    setBusy(false); if (ref.current) ref.current.value = ''
  }
  return <>
    <input ref={ref} type="file" accept=".json,application/json" hidden onChange={e => pick(e.target.files?.[0])} />
    <button className="btn fill" disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Flake className="spinflake" /> : null}{label}</button>
  </>
}

export function ProjectsDialog({ current, onOpen, onClose }: { current: Project; onOpen: (id: string) => void; onClose: () => void }) {
  const [list, setList] = useState(listProjects())
  const [remote, setRemote] = useState<ProjectInfo[]>([])
  useEffect(() => { listCloudProjects().then(setRemote) }, [])
  const refresh = () => setList(listProjects())
  const create = async (example: boolean) => {
    if (example) { const p = await createProject(exampleProject()); onOpen(p.id); return }
    const title = await ask({ title: 'New project', placeholder: 'Working title', ok: 'Create' })
    if (title) { const p = await createProject({ title }); onOpen(p.id) }
  }
  const rename = async (info: ProjectInfo) => {
    const title = await ask({ title: 'Rename project', initial: info.title, ok: 'Rename' })
    if (!title) return
    const p = await openProject(info.id)
    p.doc.transact(() => p.meta.set('title', title), 'meta'); touchProject({ ...info, title }); refresh()
  }
  const remove = async (info: ProjectInfo) => {
    if (!await confirmBox({ title: `Remove “${info.title}” from this device?`, body: 'This deletes the copy stored on this device, including its history, notes and cuts. Export an archive first if you want a backup. This cannot be undone.', ok: 'Remove', danger: true })) return
    forgetProject(info.id)
    const rest = listProjects()
    if (info.id === current.id) onOpen(rest[0]?.id || (await createProject({ title: 'Untitled project' })).id)
    else refresh()
  }
  const local = new Set(list.map(p => p.id))
  return (
    <Modal title="Projects" onClose={onClose}>
      {list.map(p => (
        <div className="card" key={p.id}>
          <div className="row">
            <b className="grow">{p.title}</b>
            {p.id === current.id ? <span className="tag">open</span> : <button className="btn small fill" onClick={() => onOpen(p.id)}>Open</button>}
            <button className="btn small" onClick={() => rename(p)}>Rename</button>
            <button className="btn small danger" onClick={() => remove(p)}>Remove</button>
          </div>
        </div>
      ))}
      {remote.filter(r => !local.has(r.id)).map(r => (
        <div className="card" key={r.id}><div className="row"><b className="grow">{r.title}</b><span className="tag">in Claude cloud</span>
          <button className="btn small fill" onClick={() => { touchProject({ ...r, updated: Date.now() }); onOpen(r.id) }}>Open here</button></div></div>
      ))}
      <div className="row">
        <button className="btn primary" onClick={() => create(false)}>New project</button>
        <ImportButton onDone={(p, merged) => { toast(merged ? 'Merged the archive into the copy on this device.' : 'Project imported.'); onOpen(p.id) }} />
        <button className="btn" onClick={() => create(true)}>Add the example</button>
      </div>
    </Modal>
  )
}

export function ExportDialog({ project, editor, settings, setSettings, onClose }: { project: Project; editor: any; settings: Settings; setSettings: (s: Settings) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(''), [fallback, setFallback] = useState<{ name: string; text: string } | null>(null)
  const name = safeName(project.title)
  const run = async (kind: 'docx' | 'md' | 'archive') => {
    setBusy(kind)
    try {
      const json = editor.getJSON()
      let file: string, data: Blob | string
      if (kind === 'docx') { file = name + '.docx'; data = await toDocx(json, project.title, settings.smf) }
      else if (kind === 'md') { file = name + '.md'; data = toMarkdown(json) }
      else { file = name + '.expandingice.json'; data = JSON.stringify(toArchive(project)) }
      const res = await saveFile(file, data)
      if (res === 'saved') toast('Saved ' + file)
      else if (res === 'unavailable') { if (typeof data === 'string') setFallback({ name: file, text: data }); else toast('Saving files isn’t available in this view.') }
    } catch (e: any) { toast('Export failed: ' + (e?.message || e)) }
    setBusy('')
  }
  const item = (kind: any, title: string, body: string) => (
    <div className="card"><div className="row"><div className="grow"><b>{title}</b><div className="small muted">{body}</div></div>
      <button className="btn fill" disabled={!!busy} onClick={() => run(kind)}>{busy === kind ? <Flake className="spinflake" /> : null}Export</button></div></div>
  )
  return (
    <Modal title="Export" onClose={onClose}>
      <p className="muted small" style={{ margin: 0 }}>Exports use the current manuscript, exactly as Read shows it.</p>
      {item('docx', 'Word document (.docx)', 'The current manuscript, ready to send.')}
      <label className="check small"><input type="checkbox" checked={settings.smf} onChange={e => setSettings({ ...settings, smf: e.target.checked })} /> Standard manuscript format (12 pt, double-spaced, # scene breaks, chapter page breaks)</label>
      {item('md', 'Markdown (.md)', 'Chapter headings and scene breaks as plain text.')}
      {item('archive', 'Full project archive', 'Manuscript, expansion history, notes, cuts and story notebook. For backup or moving between devices.')}
      {fallback && <>
        <p className="small muted" style={{ margin: 0 }}>Saving files isn’t available here, so copy the contents of <b>{fallback.name}</b> instead.</p>
        <textarea readOnly value={fallback.text.slice(0, 4000)} />
        <div className="end"><button className="btn primary" onClick={() => copyText(fallback.text)}>Copy all</button></div>
      </>}
    </Modal>
  )
}

const stateText: Record<string, string> = { idle: 'Off', connecting: 'Connecting…', syncing: 'Syncing…', synced: 'Up to date', offline: 'Offline. Changes are kept on this device and sent when it reconnects.', error: 'There is a problem' }
export function SyncDialog({ project, sync, restart, onOpen, onClose }: { project: Project; sync: SyncManager; restart: () => void; onOpen: (id: string) => void; onClose: () => void }) {
  const [cfg, setCfg] = useState(syncConfig()), [url, setUrl] = useState(cfg.ws), [hasCloud, setHasCloud] = useState<boolean | null>(null)
  const [, force] = useState(0)
  useEffect(() => sync.subscribe(() => force(x => x + 1)), [sync])
  useEffect(() => { cloud().then(c => setHasCloud(!!c)) }, [])
  const save = (c: typeof cfg) => { setCfg(c); kv.set('ei.sync', c); restart() }
  const st = (id: string) => { const s = sync.statuses[id]; return s ? stateText[s.state] + (s.detail && s.state !== 'idle' ? ` (${s.detail})` : '') : 'Off' }
  const join = async () => {
    const code = await ask({ title: 'Open a synced project', body: 'Paste the project code from your other device. The project fills in once this device connects to the same sync service.', ok: 'Open', placeholder: 'Project code' })
    if (code && /^[a-z0-9]{6,20}$/i.test(code)) { touchProject({ id: code, title: 'Synced project', updated: Date.now() }); onOpen(code) }
    else if (code) toast('That doesn’t look like a project code.')
  }
  return (
    <Modal title="Sync and storage" onClose={onClose}>
      <div className="card"><b>This device</b>
        <div className="small muted">{project.persisted ? 'Your project is saved on this device as you type, and works offline.' : 'This browser isn’t letting the app store data. Export a project archive before you close this page.'}</div></div>
      {hasCloud && <div className="card">
        <label className="check"><input type="checkbox" checked={cfg.cloud} onChange={e => save({ ...cfg, cloud: e.target.checked })} /> <b>Claude cloud</b></label>
        <div className="small muted">Keeps this project in your private Claude storage so it follows you to any device where you open this app while signed in. {cfg.cloud && <>Status: {st('cloud')}</>}</div></div>}
      <div className="card"><b>Your own sync server</b>
        <div className="small muted" style={{ marginBottom: 8 }}>Live sync through any y-websocket server you run. Status: {cfg.ws ? st('ws') : 'Off'}</div>
        <div className="row"><input type="url" style={{ flex: 1, width: 'auto', background: 'var(--snow)' }} placeholder="wss://sync.example.com" value={url} onChange={e => setUrl(e.target.value)} aria-label="Sync server address" />
          <button className="btn fill" onClick={() => save({ ...cfg, ws: url.trim() })}>{cfg.ws && cfg.ws === url.trim() ? 'Reconnect' : url.trim() ? 'Connect' : 'Turn off'}</button></div></div>
      <div className="card"><b>Sync by file</b>
        <div className="small muted" style={{ marginBottom: 8 }}>Export a project archive on one device and import it on another. Importing an archive of a project you already have merges the two, keeping both devices’ writing.</div>
        <div className="row"><ImportButton label="Import and merge" onDone={(p, merged) => { toast(merged ? 'Merged.' : 'Project imported.'); onOpen(p.id) }} /></div></div>
      <div className="card"><b>Project code</b>
        <div className="row"><code className="grow">{project.id}</code><button className="btn small" onClick={() => copyText(project.id)}>Copy</button><button className="btn small fill" onClick={join}>Open a project by code</button></div></div>
    </Modal>
  )
}

export function SettingsDialog({ settings, setSettings, onClose }: { settings: Settings; setSettings: (s: Settings) => void; onClose: () => void }) {
  const c = (k: keyof Settings, label: string) => <label className="check"><input type="checkbox" checked={settings[k]} onChange={e => setSettings({ ...settings, [k]: e.target.checked })} /> {label}</label>
  return (
    <Modal title="Settings" onClose={onClose}>
      {c('sans', 'Use a sans-serif typeface for the manuscript')}
      {c('flakes', 'Decorative snowflakes')}
      {c('modDbl', 'Alt + double-click expands a sentence')}
      {c('tips', 'Show the getting-started tips')}
      <p className="small muted" style={{ margin: 0 }}>Motion follows your system’s reduce-motion setting.</p>
    </Modal>
  )
}
