import React, { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react'

export const cls = (...a: any[]) => a.filter(Boolean).join(' ')

const BRANCH = 'M0 0V-10M0 -6.4l-2.8 -2.4M0 -6.4l2.8 -2.4M0 -3.2l-1.7 -1.5M0 -3.2l1.7 -1.5'
/** Thin-line, six-pointed snowflake. Each branch grows from one center, like a synopsis into a novel. */
export const Flake = ({ size = 18, className = '' }: { size?: number; className?: string }) => (
  <svg viewBox="-12 -12 24 24" width={size} height={size} className={cls('flake', className)} fill="none" stroke="currentColor" strokeWidth={size > 80 ? 0.5 : 1.3} strokeLinecap="round" aria-hidden="true">
    {[0, 60, 120, 180, 240, 300].map(a => <path key={a} d={BRANCH} transform={`rotate(${a})`} />)}
  </svg>
)
export const Loader = ({ label }: { label: string }) => <div className="loader" role="status"><Flake size={56} /><div>{label}</div></div>

export function useForce() { return useReducer((x: number) => x + 1, 0)[1] as () => void }
/** Re-render when the editor's state changes (throttled to a frame). */
export function useTick(editor: any) {
  const force = useForce()
  useEffect(() => {
    if (!editor) return
    let raf = 0
    const f = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(force) }
    editor.on('transaction', f); editor.on('focus', f); editor.on('blur', f)
    return () => { cancelAnimationFrame(raf); editor.off('transaction', f); editor.off('focus', f); editor.off('blur', f) }
  }, [editor])
}
/** Re-render when the project's shared data changes. */
export function useDoc(doc: any, ms = 120) {
  const force = useForce()
  useEffect(() => {
    let t: any
    const f = () => { clearTimeout(t); t = setTimeout(force, ms) }
    doc.on('update', f)
    return () => { clearTimeout(t); doc.off('update', f) }
  }, [doc])
}
export function useMedia(q: string) {
  const m = useRef(window.matchMedia(q)).current
  return useSyncExternalStore(cb => { m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }, () => m.matches)
}
/** Keep the app sized to the visible viewport so bars stay above the on-screen keyboard. */
export function useVisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const f = () => {
      const s = document.documentElement.style
      s.setProperty('--vh', vv.height + 'px'); s.setProperty('--vtop', vv.offsetTop + 'px')
    }
    f(); vv.addEventListener('resize', f); vv.addEventListener('scroll', f)
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f) }
  }, [])
}

// ---- toasts ----
type Toast = { id: number; text: string }
let toasts: Toast[] = [], tid = 0
const tsubs = new Set<() => void>()
export function toast(text: string) {
  const t = { id: ++tid, text }
  toasts = [...toasts.slice(-2), t]; tsubs.forEach(f => f())
  setTimeout(() => { toasts = toasts.filter(x => x !== t); tsubs.forEach(f => f()) }, 4200)
}
export function Toasts() {
  const list = useSyncExternalStore(cb => { tsubs.add(cb); return () => { tsubs.delete(cb) } }, () => toasts)
  return <div className="toasts" role="status" aria-live="polite">{list.map(t => <div className="toast" key={t.id}>{t.text}</div>)}</div>
}

// ---- built-in dialogs (the host may block alert/confirm/prompt) ----
type Req = { kind: 'ask' | 'confirm'; title: string; body?: string; initial?: string; ok?: string; danger?: boolean; multiline?: boolean; placeholder?: string; resolve: (v: any) => void }
let req: Req | null = null
const rsubs = new Set<() => void>()
const setReq = (r: Req | null) => { req = r; rsubs.forEach(f => f()) }
export const ask = (o: Omit<Req, 'kind' | 'resolve'>) => new Promise<string | null>(resolve => setReq({ ...o, kind: 'ask', resolve }))
export const confirmBox = (o: Omit<Req, 'kind' | 'resolve'>) => new Promise<boolean>(resolve => setReq({ ...o, kind: 'confirm', resolve }))
export function DialogHost() {
  const r = useSyncExternalStore(cb => { rsubs.add(cb); return () => { rsubs.delete(cb) } }, () => req)
  const [v, setV] = useState('')
  useEffect(() => { setV(r?.initial || '') }, [r])
  if (!r) return null
  const done = (val: any) => { r.resolve(val); setReq(null) }
  const submit = () => done(r.kind === 'ask' ? (v.trim() ? v.trim() : null) : true)
  return (
    <Modal title={r.title} onClose={() => done(r.kind === 'ask' ? null : false)}>
      {r.body && <div className="muted">{r.body}</div>}
      {r.kind === 'ask' && (r.multiline
        ? <textarea autoFocus value={v} placeholder={r.placeholder} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit() }} />
        : <input type="text" autoFocus value={v} placeholder={r.placeholder} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') submit() }} />)}
      <div className="end">
        <button className="btn fill" onClick={() => done(r.kind === 'ask' ? null : false)}>Cancel</button>
        <button className={cls('btn', r.danger ? 'danger solid' : 'primary')} onClick={submit}>{r.ok || 'OK'}</button>
      </div>
    </Modal>
  )
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f)
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="row"><h2 className="grow">{title}</h2><button className="btn small" onClick={onClose}>Close</button></div>
        {children}
      </div>
    </div>
  )
}
export function Menu({ label, children, className = '' }: { label: React.ReactNode; children: (close: () => void) => React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const f = (e: Event) => { if (!ref.current?.contains(e.target as any)) setOpen(false) }
    document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f)
  }, [open])
  return (
    <div className="menu-wrap" ref={ref}>
      <button className={cls('btn', className, open && 'on')} aria-label={typeof label === 'string' ? label : undefined} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>{label === 'More' ? <Icon name="more" /> : label}</button>
      {open && <div className="menu" role="menu">{children(() => setOpen(false))}</div>}
    </div>
  )
}
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); toast('Copied.') } catch { toast('Copying isn’t available here.') }
}

const paths = {
  undo: 'M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2',
  redo: 'm15 5 6 6-6 6m5-6H10a6 6 0 0 0-6 6v2',
  heading: 'M5 5v14M19 5v14M5 12h14',
  quote: 'M4 13h6V6H4v7q0 4-2 5m12-5h6V6h-6v7q0 4-2 5',
  chapter: 'M6 20a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h8v6M4 18q0-2 2-2h5M17 13v8m-4-4h8',
  scene: 'M3 12h4m10 0h4M12 8l3 4-3 4-3-4z',
  read: 'M12 7Q8 4 2 5v14q6-1 10 2 4-3 10-2V5q-6-1-10 2v14',
  notes: 'M5 3h14q2 0 2 2v9l-7 7H5q-2 0-2-2V5q0-2 2-2M14 21v-5q0-2 2-2h5M8 8h8M8 12h3',
  source: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l3 2',
  cuts: 'M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 8l13 12M8 16 21 4',
  down: 'm7 10 5 5 5-5',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  outline: 'M3 6h1m4 0h13M3 12h1m4 0h13M3 18h1m4 0h13',
  close: 'M6 6l12 12M18 6 6 18',
}
export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth={name === 'more' ? 3.6 : 2} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
