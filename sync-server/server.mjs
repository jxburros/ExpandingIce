// Minimal self-hosted sync server for ExpandingIce (y-websocket protocol).
// It relays CRDT updates between devices and keeps one merged copy per project in ./data.
//   PORT=1234 TOKEN=some-secret node server.mjs
// Then in the app: More > Sync and storage > Your own sync server > wss://your-host/?token=some-secret
import { WebSocketServer } from 'ws'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import * as sync from 'y-protocols/sync'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'

const PORT = Number(process.env.PORT || 1234), TOKEN = process.env.TOKEN || '', DATA = process.env.DATA_DIR || './data'
fs.mkdirSync(DATA, { recursive: true })
const rooms = new Map()            // name -> { doc, conns:Set, timer }

function room(name) {
  let r = rooms.get(name)
  if (r) return r
  const doc = new Y.Doc(), file = path.join(DATA, name + '.bin')
  if (fs.existsSync(file)) Y.applyUpdate(doc, fs.readFileSync(file))
  r = { doc, conns: new Set(), timer: null }
  doc.on('update', (update, origin) => {
    const enc = encoding.createEncoder()
    encoding.writeVarUint(enc, 0); sync.writeUpdate(enc, update)
    const msg = encoding.toUint8Array(enc)
    for (const c of r.conns) if (c !== origin && c.readyState === 1) c.send(msg)
    clearTimeout(r.timer)
    r.timer = setTimeout(() => fs.writeFile(file + '.tmp', Y.encodeStateAsUpdate(doc), e => { if (!e) fs.rename(file + '.tmp', file, () => {}) }), 1000)
  })
  rooms.set(name, r)
  return r
}

const server = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ExpandingIce sync server\n') })
const wss = new WebSocketServer({ server })
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x'), name = decodeURIComponent(url.pathname.split('/').pop() || '')
  if (!/^[\w-]{1,80}$/.test(name) || (TOKEN && url.searchParams.get('token') !== TOKEN)) { ws.close(4401, 'unauthorized'); return }
  const r = room(name)
  r.conns.add(ws)
  ws.binaryType = 'arraybuffer'
  ws.on('message', data => {
    try {
      const dec = decoding.createDecoder(new Uint8Array(data)), enc = encoding.createEncoder()
      if (decoding.readVarUint(dec) !== 0) return                 // only document sync; presence is ignored
      encoding.writeVarUint(enc, 0)
      sync.readSyncMessage(dec, enc, r.doc, ws)
      if (encoding.length(enc) > 1) ws.send(encoding.toUint8Array(enc))
    } catch (e) { console.error('bad message', e.message) }
  })
  ws.on('close', () => r.conns.delete(ws))
  const enc = encoding.createEncoder()
  encoding.writeVarUint(enc, 0); sync.writeSyncStep1(enc, r.doc)
  ws.send(encoding.toUint8Array(enc))
})
server.listen(PORT, () => console.log(`ExpandingIce sync server on :${PORT}${TOKEN ? ' (token required)' : ''}`))
