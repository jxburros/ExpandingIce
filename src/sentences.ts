// Sentence detection: a locale-aware segmenter as the baseline, with fiction rules on top
// (abbreviations, dialogue tags after closing quotes, ellipses, em-dash interruptions).
const ABBR = /(?:^|[\s"“‘'(\[—-])(?:Mr|Mrs|Ms|Mx|Dr|St|Prof|Sr|Jr|Capt|Lt|Col|Gen|Sgt|Rev|Hon|Mt|Ft|vs|etc|No|Vol|Ave|Blvd|e\.g|i\.e|[A-Z])\.["”’']?\s*$/
const seg = typeof Intl !== 'undefined' && (Intl as any).Segmenter
  ? new (Intl as any).Segmenter(undefined, { granularity: 'sentence' }) : null

export function splitSentences(text: string): [number, number][] {
  const raw: [number, number][] = []
  if (seg) for (const s of seg.segment(text)) raw.push([s.index, s.index + s.segment.length])
  else {
    const re = /[^.!?…]*(?:[.!?…]+["”’')\]]*\s*|$)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) && m[0].length) raw.push([m.index, m.index + m[0].length])
    if (!raw.length) raw.push([0, text.length])
  }
  const merged: [number, number][] = []
  for (const r of raw) {
    const prev = merged[merged.length - 1]
    if (prev) {
      const a = text.slice(prev[0], prev[1]), b = text.slice(r[0], r[1])
      const tagAfterQuote = /^[\s"”’')\]]*[a-z]/.test(b)      // “Stop!” she said.  /  Well... maybe.
      const onlyClosers = /^[\s"”’')\]]*$/.test(b)
      const noTerminator = !/[.!?…—"”’'\n]\s*$/.test(a)
      if (ABBR.test(a) || tagAfterQuote || onlyClosers || noTerminator) { prev[1] = r[1]; continue }
    }
    merged.push([r[0], r[1]])
  }
  // Em-dash interruption inside dialogue: “I didn't—” He stopped.
  const out: [number, number][] = []
  for (const [s, e] of merged) {
    let start = s
    const re = /—["”’']\s+(?=[A-Z"“‘])/g
    const chunk = text.slice(s, e)
    let m: RegExpExecArray | null
    while ((m = re.exec(chunk))) { out.push([start, s + m.index + m[0].length]); start = s + m.index + m[0].length }
    out.push([start, e])
  }
  return out.map(([s, e]) => {
    while (s < e && /\s/.test(text[s])) s++
    while (e > s && /\s/.test(text[e - 1])) e--
    return [s, e] as [number, number]
  }).filter(([s, e]) => e > s)
}

/** The sentence containing `pos`, as a manuscript range. Null outside prose. */
export function sentenceRangeAt(doc: any, pos: number): { from: number; to: number } | null {
  const $p = doc.resolve(Math.min(Math.max(pos, 0), doc.content.size))
  const par = $p.parent
  if (!par.isTextblock || par.type.name === 'chapter') return null
  const text = par.textBetween(0, par.content.size, undefined, '\n')
  if (!text.trim()) return null
  const off = $p.parentOffset, ss = splitSentences(text)
  if (!ss.length) return null
  const r = ss.find(([s, e]) => off >= s && off <= e) || ss.find(([s]) => s >= off) || ss[ss.length - 1]
  return { from: $p.start() + r[0], to: $p.start() + r[1] }
}
