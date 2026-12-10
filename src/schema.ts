import { Node, Mark, Extension, mergeAttributes, getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { ySyncPlugin, yUndoPlugin, undo, redo } from 'y-prosemirror'
import { sentenceRangeAt } from './sentences'

/** A chapter heading. Its text is the optional title; numbering is automatic. */
export const Chapter = Node.create({
  name: 'chapter', group: 'block', content: 'text*', marks: '', defining: true,
  parseHTML() { return [{ tag: 'h1' }] },
  renderHTML({ HTMLAttributes }) { return ['h1', mergeAttributes(HTMLAttributes, { class: 'chapter' }), 0] },
})

/** A scene break. `label` is a working label shown only in the outline. */
export const SceneBreak = Node.create({
  name: 'sceneBreak', group: 'block', atom: true, selectable: true,
  addAttributes() { return { label: { default: '', rendered: false } } },
  parseHTML() { return [{ tag: 'div[data-scene]' }, { tag: 'hr' }] },
  renderHTML() { return ['div', { 'data-scene': '', class: 'scene-break' }] },
})

// Mark-based stable anchors. Marks ride along with the text through edits, moves and sync.
const idMark = (name: string, opts: any) => Mark.create({
  name, ...opts,
  addAttributes() {
    return { id: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-' + name), renderHTML: (a: any) => ({ ['data-' + name]: a.id }) } }
  },
  parseHTML() { return [{ tag: `span[data-${name}]` }] },
  renderHTML({ HTMLAttributes }: any) { return ['span', mergeAttributes(HTMLAttributes, { class: name }), 0] },
})
/** Provenance: the ID of the event (Apply / Shorten / Restore) that produced this span. */
export const Prov = idMark('prov', { inclusive: true })
/** The source range of an open or unapplied draft. */
export const Draft = idMark('draft', { inclusive: false })
/** A passage note anchor. Notes may overlap. */
export const Note = idMark('note', { inclusive: false, excludes: '' })

export const baseExtensions = (history: boolean) => [
  StarterKit.configure({
    history: history ? {} : false, heading: { levels: [2, 3] },
    bulletList: false, orderedList: false, listItem: false, code: false, codeBlock: false, strike: false, horizontalRule: false,
  } as any),
  Chapter, SceneBreak, Prov, Draft, Note,
]
export const schema = getSchema(baseExtensions(false))

/** Binds an editor to a Yjs fragment, with an undo manager the app can extend to other shared types. */
export const Collab = Extension.create<{ fragment: any; makeUndoManager: () => any }>({
  name: 'collab',
  addOptions() { return { fragment: null, makeUndoManager: () => null } },
  addProseMirrorPlugins() {
    return [ySyncPlugin(this.options.fragment), yUndoPlugin({ undoManager: this.options.makeUndoManager() })]
  },
  addKeyboardShortcuts() {
    return {
      'Mod-z': () => undo(this.editor.state), 'Mod-y': () => redo(this.editor.state), 'Shift-Mod-z': () => redo(this.editor.state),
    }
  },
})

export const iceKey = new PluginKey('ice')
/** Manuscript-only UI: Expand shortcut, Expand mode hover, modifier + double-click, depth heatmap. */
export const IceUI = Extension.create<any>({
  name: 'iceUI',
  addOptions() {
    return { depthOf: (_id: string) => 0, onExpand: (_f: number, _t: number) => {}, onExpandCurrent: () => {}, flags: () => ({ modDbl: true }) }
  },
  addKeyboardShortcuts() { return { 'Mod-e': () => { this.options.onExpandCurrent(); return true } } },
  addProseMirrorPlugins() {
    const o = this.options
    let lastSel: { from: number; to: number; t: number } | null = null
    const selAt = (pos: number) => lastSel && Date.now() - lastSel.t < 700 && pos >= lastSel.from && pos <= lastSel.to ? lastSel : null
    return [new Plugin({
      key: iceKey,
      state: {
        init: () => ({ heat: false, mode: false, hover: null as any }),
        apply(tr, v) {
          const m = tr.getMeta(iceKey)
          let n = m ? { ...v, ...m } : v
          if (tr.docChanged && n.hover) n = { ...n, hover: null }
          return n
        },
      },
      props: {
        decorations(state) {
          const s = iceKey.getState(state), decos: Decoration[] = []
          if (s.heat) state.doc.descendants((node, pos) => {
            if (!node.isText) return
            const p = node.marks.find(m => m.type.name === 'prov')
            decos.push(Decoration.inline(pos, pos + node.nodeSize, { class: 'heat h' + (p ? Math.min(4, o.depthOf(p.attrs.id)) : 0) }))
          })
          if (s.mode && s.hover) decos.push(Decoration.inline(s.hover.from, s.hover.to, { class: 'hover-sentence' }))
          return decos.length ? DecorationSet.create(state.doc, decos) : null
        },
        handleDOMEvents: {
          mousemove(view, e) {
            const s = iceKey.getState(view.state)
            if (!s.mode) return false
            const p = view.posAtCoords({ left: e.clientX, top: e.clientY })
            const r = p ? sentenceRangeAt(view.state.doc, p.pos) : null, h = s.hover
            if (r?.from !== h?.from || r?.to !== h?.to) view.dispatch(view.state.tr.setMeta(iceKey, { hover: r }).setMeta('addToHistory', false))
            return false
          },
          mouseleave(view) {
            if (iceKey.getState(view.state).hover) view.dispatch(view.state.tr.setMeta(iceKey, { hover: null }).setMeta('addToHistory', false))
            return false
          },
          mousedown(view) {
            const sel = view.state.selection
            if (!sel.empty) lastSel = { from: sel.from, to: sel.to, t: Date.now() }
            return false
          },
        },
        handleClick(view, pos) {
          if (!iceKey.getState(view.state).mode) return false
          const sel = selAt(pos)
          if (sel) { o.onExpand(sel.from, sel.to); return true }
          const r = sentenceRangeAt(view.state.doc, pos)
          if (r) { o.onExpand(r.from, r.to); return true }
          return false
        },
        handleDoubleClick(view, pos, e) {
          if (!e.altKey || !o.flags().modDbl) return false
          const sel = selAt(pos), r = sel || sentenceRangeAt(view.state.doc, pos)
          if (r) { o.onExpand(r.from, r.to); return true }
          return false
        },
      },
    })]
  },
})
