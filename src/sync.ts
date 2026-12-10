// Sync framework. A project is a CRDT (Y.Doc), so any transport that can carry Yjs updates
// between devices can sync it, in any order, with automatic merging. To add a transport,
// implement SyncAdapter and register it in SyncManager.adapters().
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { Project, kv, uid } from './store'

export type SyncStatus = { state: 'idle' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'error'; detail?: string }
export interface SyncAdapter {
  id: string
  label: string
  /** Start syncing `project.doc`. Report progress through `status`. Return a disconnect function. */
  connect(project: Project, status: (s: SyncStatus) => void): () => void
}

export const toB64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
export const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

/** Keeps several tabs or windows on the same device in step. Always on. */
export const tabsAdapter: SyncAdapter = {
  id: 'tabs', label: 'Other tabs on this device',
  connect(p, status) {
    let ch: BroadcastChannel
    try { ch = new BroadcastChannel('expandingice-' + p.id) } catch { return () => {} }
    const O = {}
    const onUpdate = (u: Uint8Array, origin: any) => { if (origin !== O) ch.postMessage({ t: 'u', u }) }
    p.doc.on('update', onUpdate)
    ch.onmessage = e => {
      const m = e.data
      if (m.t === 'u') Y.applyUpdate(p.doc, m.u, O)
      else { ch.postMessage({ t: 'u', u: Y.encodeStateAsUpdate(p.doc, m.sv) }); if (m.t === 'hello') ch.postMessage({ t: 'sv', sv: Y.encodeStateVector(p.doc) }) }
    }
    ch.postMessage({ t: 'hello', sv: Y.encodeStateVector(p.doc) })
    status({ state: 'synced' })
    return () => { p.doc.off('update', onUpdate); ch.close() }
  },
}

/** Live sync through any y-websocket compatible server (for example the one in /sync-server). */
export const websocketAdapter = (url: string): SyncAdapter => ({
  id: 'ws', label: 'Your sync server',
  connect(p, status) {
    status({ state: 'connecting' })
    let provider: WebsocketProvider
    try {
      const u = new URL(url), params = Object.fromEntries(u.searchParams.entries())
      u.search = ''
      provider = new WebsocketProvider(u.toString().replace(/\/$/, ''), 'expandingice-' + p.id, p.doc, { params })
    } catch (e: any) { status({ state: 'error', detail: String(e?.message || e) }); return () => {} }
    provider.on('status', (e: any) => status({ state: e.status === 'connected' ? 'syncing' : e.status === 'connecting' ? 'connecting' : 'offline' }))
    provider.on('sync', (ok: boolean) => ok && status({ state: 'synced' }))
    provider.on('connection-error', () => status({ state: 'offline', detail: 'Can’t reach the server' }))
    return () => provider.destroy()
  },
})

// ---- Claude cloud: the signed-in person's private storage when the app runs as a Claude artifact.
let cloudP: Promise<any> | null = null
export function cloud(): Promise<{ db: any; col: any } | null> {
  return cloudP ||= (async () => {
    const c = (window as any).claude
    if (!c?.use) return null
    try {
      const [db, user] = await Promise.all([c.use('db'), c.use('user')])
      const id = db && user ? await user.id() : null
      return id ? { db, col: db.collection('data/users/' + id) } : null
    } catch { return null }
  })()
}
export async function listCloudProjects(): Promise<{ id: string; title: string; updated: number }[]> {
  const c = await cloud()
  if (!c) return []
  try {
    const qs = await c.col.where('kind', '==', 'head').get()
    return qs.docs.map((d: any) => d.data()).filter((v: any) => v?.id).map((v: any) => ({ id: String(v.id), title: String(v.title || 'Untitled project'), updated: Number(v.updated) || 0 }))
  } catch { return [] }
}
const CHUNK = 150_000
/**
 * Each push writes only what the cloud is missing, as a small update document. Updates merge in
 * any order, so two devices can write at once without overwriting each other. Old updates are
 * periodically folded into one snapshot.
 */
export const cloudAdapter: SyncAdapter = {
  id: 'cloud', label: 'Claude cloud',
  connect(p, status) {
    let stopped = false, unsub = () => {}, timer: any, loadTimer: any, pushing = false, ready = false, dirty = false, headTitle: string | null = null
    const shadow = new Y.Doc(), seen = new Set<string>(), groups = new Map<string, Map<number, string>>(), O = {}
    let remoteIds: string[] = []
    const onUpdate = (_u: Uint8Array, origin: any) => { if (origin !== O) schedule() }
    const schedule = (ms = 4000) => { dirty = true; clearTimeout(timer); timer = setTimeout(push, ms) }
    let col: any
    const writeGroup = async (update: Uint8Array) => {
      const b = toB64(update), g = uid(), n = Math.max(1, Math.ceil(b.length / CHUNK)), ids: string[] = []
      for (let i = 0; i < n; i++) {
        const id = `u-${p.id}-${g}-${i}`
        seen.add(id); ids.push(id)
        await col.doc(id).set({ pid: p.id, kind: 'u', g, i, n, d: b.slice(i * CHUNK, (i + 1) * CHUNK), t: Date.now() })
      }
      Y.applyUpdate(shadow, update)
      return ids
    }
    const push = async () => {
      if (stopped || !ready) return
      if (pushing) { dirty = true; return }
      pushing = true; dirty = false
      try {
        const diff = Y.encodeStateAsUpdate(p.doc, Y.encodeStateVector(shadow))
        if (diff.length > 2) { status({ state: 'syncing' }); await writeGroup(diff) }
        if (headTitle !== p.title) {
          await col.doc('p-' + p.id).set({ pid: 'head', kind: 'head', id: p.id, title: p.title, updated: Date.now() })
          headTitle = p.title
        }
        if (remoteIds.length > 40 && groups.size === 0) {      // fold history into one snapshot
          const old = remoteIds.filter(id => seen.has(id))
          const keep = new Set(await writeGroup(Y.encodeStateAsUpdate(p.doc)))
          for (const id of old) if (!keep.has(id)) await col.doc(id).delete()
        }
        status({ state: 'synced' })
      } catch (e: any) {
        status({ state: e?.code === 'quota_exceeded' ? 'error' : 'offline', detail: e?.code === 'quota_exceeded' ? 'Cloud storage is full' : 'Will retry' })
        if (e?.code !== 'quota_exceeded' && e?.code !== 'invalid_argument' && e?.code !== 'revoked') schedule(20000)
      } finally { pushing = false; if (dirty) schedule() }
    }
    status({ state: 'connecting' })
    cloud().then(c => {
      if (stopped) return
      if (!c) { status({ state: 'idle', detail: 'unavailable' }); return }
      col = c.col
      loadTimer = setTimeout(() => { if (!ready) status({ state: 'offline', detail: 'Can’t reach Claude cloud yet' }) }, 10000)
      c.col.doc('p-' + p.id).get().then((s: any) => { if (s.exists && !s.metadata?.fromCache) headTitle = s.data()?.title ?? null }).catch(() => {})
      unsub = c.col.where('pid', '==', p.id).onSnapshot((qs: any) => {
        remoteIds = qs.docs.map((d: any) => d.id)
        for (const d of qs.docs) {
          if (seen.has(d.id)) continue
          const v = d.data()
          if (!v || v.kind !== 'u' || typeof v.d !== 'string') continue
          seen.add(d.id)
          const g = groups.get(v.g) || new Map<number, string>()
          g.set(v.i, v.d); groups.set(v.g, g)
          if (g.size >= v.n) {
            groups.delete(v.g)
            try {
              const u = fromB64(Array.from({ length: v.n }, (_, i) => g.get(i)).join(''))
              Y.applyUpdate(shadow, u); Y.applyUpdate(p.doc, u, O)
            } catch {}
          }
        }
        if (!qs.metadata?.fromCache && !ready) { ready = true; clearTimeout(loadTimer); schedule(300) }
        else if (ready && !pushing && !dirty) status({ state: 'synced' })
      }, (e: any) => status({ state: 'error', detail: e?.code }))
      p.doc.on('update', onUpdate)
    })
    return () => { stopped = true; clearTimeout(timer); clearTimeout(loadTimer); unsub(); p.doc.off('update', onUpdate); shadow.destroy() }
  },
}

export type SyncConfig = { cloud: boolean; ws: string }
export const syncConfig = () => kv.get<SyncConfig>('ei.sync', { cloud: true, ws: '' })

export class SyncManager {
  statuses: Record<string, SyncStatus> = {}
  private stops: (() => void)[] = []
  private subs = new Set<() => void>()
  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn) } }
  /** Register new transports here. */
  adapters(cfg = syncConfig()): SyncAdapter[] {
    return [tabsAdapter, ...(cfg.ws ? [websocketAdapter(cfg.ws)] : []), ...(cfg.cloud ? [cloudAdapter] : [])]
  }
  start(p: Project) {
    this.stop()
    for (const a of this.adapters()) {
      this.stops.push(a.connect(p, s => { this.statuses = { ...this.statuses, [a.id]: s }; this.subs.forEach(f => f()) }))
    }
  }
  stop() { this.stops.forEach(f => f()); this.stops = []; this.statuses = {}; this.subs.forEach(f => f()) }
  /** One line for the toolbar: the state of sync beyond this device. */
  summary(): SyncStatus {
    const remote = ['ws', 'cloud'].map(k => this.statuses[k]).filter(s => s && !(s.state === 'idle'))
    if (!remote.length) return { state: 'idle' }
    const order = ['error', 'offline', 'connecting', 'syncing', 'synced']
    return remote.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))[0]
  }
}
