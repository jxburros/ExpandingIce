import * as Y from 'yjs'
import { yXmlFragmentToProsemirrorJSON } from 'y-prosemirror'
import { Project, createProject, openProject, listProjects, touchProject, uid } from './store'
import { toB64, fromB64 } from './sync'

const chapterLine = (n: number, title: string) => (title.trim() ? `Chapter ${n}: ${title.trim()}` : `Chapter ${n}`)

// ---- Markdown ----------------------------------------------------------------------------------
const esc = (s: string) => s.replace(/([\\*_`])/g, '\\$1')
function mdInline(node: any): string {
  return (node.content || []).map((c: any) => {
    if (c.type === 'hardBreak') return '  \n'
    let s = esc(c.text || '')
    const has = (m: string) => c.marks?.some((x: any) => x.type === m)
    if (has('italic')) s = `*${s}*`
    if (has('bold')) s = `**${s}**`
    return s
  }).join('')
}
export function toMarkdown(json: any): string {
  let n = 0
  const block = (b: any): string => {
    switch (b.type) {
      case 'chapter': return '# ' + chapterLine(++n, (b.content || []).map((c: any) => c.text).join(''))
      case 'sceneBreak': return '* * *'
      case 'heading': return '#'.repeat(b.attrs?.level || 2) + ' ' + mdInline(b)
      case 'blockquote': return (b.content || []).map(block).join('\n\n').split('\n').map((l: string) => '> ' + l).join('\n')
      default: return mdInline(b)
    }
  }
  return (json.content || []).map(block).join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// ---- .docx -------------------------------------------------------------------------------------
export async function toDocx(json: any, title: string, standard: boolean): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, AlignmentType } = await import('docx')
  const line = standard ? 480 : 300
  let n = 0
  const runs = (b: any, extra: any = {}) => (b.content || []).map((c: any) => c.type === 'hardBreak' ? new TextRun({ break: 1 }) : new TextRun({
    text: c.text || '', bold: c.marks?.some((m: any) => m.type === 'bold') || extra.bold, italics: c.marks?.some((m: any) => m.type === 'italic'),
  }))
  const out: any[] = []
  let first = true                                  // no first-line indent after a heading or break
  const block = (b: any, quote = false) => {
    if (b.type === 'chapter') {
      const text = chapterLine(++n, (b.content || []).map((c: any) => c.text).join(''))
      out.push(new Paragraph({ children: [new TextRun({ text, bold: !standard })], alignment: AlignmentType.CENTER, pageBreakBefore: out.length > 0, spacing: { line, before: standard ? 2880 : 480, after: line } }))
      first = true
    } else if (b.type === 'sceneBreak') {
      out.push(new Paragraph({ children: [new TextRun(standard ? '#' : '* * *')], alignment: AlignmentType.CENTER, spacing: { line, before: standard ? 0 : 200, after: standard ? 0 : 200 } }))
      first = true
    } else if (b.type === 'heading') {
      out.push(new Paragraph({ children: runs(b, { bold: true }), spacing: { line, before: 240, after: 120 }, keepNext: true })); first = true
    } else if (b.type === 'blockquote') (b.content || []).forEach((c: any) => block(c, true))
    else {
      out.push(new Paragraph({ children: runs(b), spacing: { line, before: 0, after: standard ? 0 : 0 }, indent: { firstLine: first && !standard ? 0 : 720, left: quote ? 720 : 0, right: quote ? 720 : 0 } }))
      first = false
    }
  }
  ;(json.content || []).forEach((b: any) => block(b))
  const doc = new Document({
    title, creator: 'ExpandingIce',
    styles: { default: { document: { run: { font: 'Times New Roman', size: 24 } } } },
    sections: [{ properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children: out.length ? out : [new Paragraph('')] }],
  })
  return Packer.toBlob(doc)
}

// ---- Full project archive (documented in docs/FORMAT.md) ---------------------------------------
export function toArchive(p: Project) {
  return {
    format: 'expandingice-archive', version: 1, exportedAt: new Date().toISOString(),
    project: { id: p.id, title: p.title, created: p.meta.get('created') || null },
    manuscript: yXmlFragmentToProsemirrorJSON(p.frag),
    notebook: yXmlFragmentToProsemirrorJSON(p.notebook),
    events: p.events.toArray(),
    notes: Array.from(p.notes.values()),
    cuts: Array.from(p.cuts.values()),
    drafts: Object.fromEntries(p.drafts.entries()),
    crdt: toB64(Y.encodeStateAsUpdate(p.doc)),
  }
}
/** Import an archive. An archive of a project already on this device is merged into it (sync by file). */
export async function importArchive(text: string): Promise<{ project: Project; merged: boolean }> {
  let a: any
  try { a = JSON.parse(text) } catch { throw new Error('That file is not an ExpandingIce archive.') }
  if (a?.format !== 'expandingice-archive') throw new Error('That file is not an ExpandingIce archive.')
  if (a.version > 1) throw new Error('This archive was made by a newer version of ExpandingIce.')
  if (a.crdt) {
    const update = fromB64(a.crdt), id = String(a.project?.id || uid())
    const merged = listProjects().some(p => p.id === id)
    const project = await openProject(id)
    Y.applyUpdate(project.doc, update, 'import')
    touchProject({ id, title: project.title, updated: Date.now() })
    return { project, merged }
  }
  // Readable sections only (hand-made or converted archive): rebuild a fresh project.
  const project = await createProject({ title: a.project?.title || 'Imported project', manuscript: a.manuscript, notebook: a.notebook, events: a.events, notes: a.notes, cuts: a.cuts, drafts: a.drafts })
  return { project, merged: false }
}

// ---- Saving files ------------------------------------------------------------------------------
const claudeNs = (window as any).claude
const downloadsP: Promise<any> = claudeNs?.use ? Promise.resolve(claudeNs.use('downloads')).catch(() => null) : Promise.resolve(undefined)
export const safeName = (s: string) => (s.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'ExpandingIce').slice(0, 80)
/** Returns 'saved', 'declined', or 'unavailable' (the caller can then offer Copy). */
export async function saveFile(filename: string, data: Blob | string): Promise<'saved' | 'declined' | 'unavailable'> {
  const dl = await Promise.race([downloadsP, new Promise(r => setTimeout(() => r(claudeNs?.use ? null : undefined), 1500))])
  if (dl) {
    try { await dl.save({ filename, data }); return 'saved' }
    catch (e: any) { return e?.code === 'declined' ? 'declined' : 'unavailable' }
  }
  if (dl === null) return 'unavailable'           // inside a host that blocks direct downloads
  const blob = typeof data === 'string' ? new Blob([data], { type: 'text/plain' }) : data
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  return 'saved'
}
