// Pure frame layout for narrated lesson videos. Everything is derived from the output size,
// so the same lesson renders consistently at 720p and 1080p and in every aspect ratio.

export type Aspect = '16:9' | '9:16' | '1:1'
export type Resolution = 720 | 1080
export type Size = { width: number; height: number }
export type Rect = { x: number; y: number; w: number; h: number }

export const videoSizes: Record<Aspect, { label: string; description: string; sizes: Record<Resolution, Size & { label: string }> }> = {
  '16:9': {
    label: 'Landscape 16:9',
    description: 'YouTube, slides, classroom screens',
    sizes: { 720: { width: 1280, height: 720, label: '1280 × 720 (720p)' }, 1080: { width: 1920, height: 1080, label: '1920 × 1080 (1080p)' } },
  },
  '9:16': {
    label: 'Portrait 9:16',
    description: 'Shorts, Reels, phones',
    sizes: { 720: { width: 720, height: 1280, label: '720 × 1280 (720p)' }, 1080: { width: 1080, height: 1920, label: '1080 × 1920 (1080p)' } },
  },
  '1:1': {
    label: 'Square 1:1',
    description: 'Social feeds',
    sizes: { 720: { width: 720, height: 720, label: '720 × 720' }, 1080: { width: 1080, height: 1080, label: '1080 × 1080' } },
  },
}

export function videoSize(aspect: Aspect, resolution: Resolution): Size {
  const s = videoSizes[aspect].sizes[resolution]
  return { width: s.width, height: s.height }
}

export type VideoLayout = {
  width: number
  height: number
  aspect: Aspect
  /** Shorter side: every size below scales with it. */
  unit: number
  /** Title-safe (5 % margins) and action-safe (3.5 % margins) areas. */
  safe: Rect
  action: Rect
  gap: number
  radius: number
  pad: number
  fonts: {
    subtitle: number
    chip: number
    formula: number
    label: number
    value: number
    title: number
    body: number
    small: number
    tag: number
  }
  subtitleLines: number
  subtitleLineHeight: number
  /** Maximum boxes; drawn cards shrink to their content inside them. */
  chip: Rect
  formula: Rect
  values: Rect
  valueRows: number
  valueRowHeight: number
  subtitle: Rect
  title: Rect
  result: Rect
  /** Centre of the area left free for the 3D picture (the camera is offset so the scene centres here). */
  focus: { x: number; y: number }
}

const r = (x: number, y: number, w: number, h: number): Rect => ({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) })

export function aspectOf(width: number, height: number): Aspect {
  const a = width / height
  if (a > 1.25) return '16:9'
  if (a < 0.8) return '9:16'
  return '1:1'
}

/** Layout for a frame of the given size. */
export function videoLayout(width: number, height: number): VideoLayout {
  const aspect = aspectOf(width, height)
  const unit = Math.min(width, height)
  const safe = r(width * 0.05, height * 0.05, width * 0.9, height * 0.9)
  const action = r(width * 0.035, height * 0.035, width * 0.93, height * 0.93)
  const gap = Math.round(unit * 0.018)
  const pad = Math.round(unit * 0.022)
  const radius = Math.round(unit * 0.018)
  const compact = aspect === '1:1'
  const fonts = {
    subtitle: Math.round(unit * 0.042 * 1.1),
    chip: Math.round(unit * (compact ? 0.024 : 0.026)),
    formula: Math.round(unit * (compact ? 0.034 : 0.038)),
    label: Math.round(unit * 0.021),
    value: Math.round(unit * (compact ? 0.026 : 0.029)),
    title: Math.round(unit * (aspect === '9:16' ? 0.07 : 0.066)),
    body: Math.round(unit * 0.031),
    small: Math.round(unit * 0.022),
    tag: Math.round(unit * 0.019),
  }
  const subtitleLines = 2
  const subtitleLineHeight = Math.round(fonts.subtitle * 1.28)
  const subH = subtitleLines * subtitleLineHeight + Math.round(fonts.subtitle * 0.95)
  const subW = aspect === '16:9' ? safe.w * 0.84 : safe.w
  const subtitle = r(safe.x + (safe.w - subW) / 2, safe.y + safe.h - subH, subW, subH)

  const chipH = Math.round(fonts.chip * 2)
  const valuesW = aspect === '9:16' ? safe.w : safe.w * (compact ? 0.4 : 0.3)
  const chip = r(safe.x, safe.y, aspect === '9:16' ? safe.w : Math.min(safe.w * 0.6, safe.w - valuesW - gap), chipH)
  const valueRowHeight = Math.round(fonts.value * 1.55)
  const valueRows = 4
  const valuesH = pad * 2 + fonts.tag * 1.6 + valueRows * valueRowHeight
  const formulaH = Math.round(fonts.formula * (aspect === '9:16' ? 3.6 : 3.2) + pad * 2)
  const below = chip.y + chip.h + gap
  let formula: Rect, values: Rect, result: Rect, title: Rect, focus: { x: number; y: number }
  if (aspect === '9:16') {
    // Portrait: chip, formula and values stacked at the top; subtitles at the bottom; 3D in between.
    formula = r(safe.x, below, safe.w, formulaH)
    values = r(safe.x, formula.y + formula.h + gap, safe.w, valuesH)
    result = r(safe.x, below, safe.w, values.y + values.h - below)
    const top = values.y + values.h + gap
    title = r(safe.x, top, safe.w, subtitle.y - gap - top)
    focus = { x: width / 2, y: (top + subtitle.y) / 2 }
  } else {
    // Landscape and square: formula card top-left, values card top-right.
    values = r(safe.x + safe.w - valuesW, safe.y, valuesW, valuesH)
    const formulaW = safe.w - valuesW - gap
    formula = r(safe.x, below, compact ? formulaW : Math.min(formulaW, safe.w * 0.56), formulaH)
    const resultH = Math.min(subtitle.y - gap - below, Math.round(unit * (compact ? 0.42 : 0.4)))
    result = r(safe.x, below, formulaW, resultH)
    const tw = aspect === '16:9' ? safe.w * 0.72 : safe.w
    const th = Math.min(subtitle.y - gap - safe.y, unit * (compact ? 0.62 : 0.6))
    title = r(safe.x + (safe.w - tw) / 2, safe.y + (subtitle.y - gap - safe.y - th) / 2, tw, th)
    const freeTop = compact ? formula.y + formula.h * 0.5 : safe.y + chipH
    focus = { x: width / 2, y: (freeTop + subtitle.y) / 2 }
  }
  return {
    width,
    height,
    aspect,
    unit,
    safe,
    action,
    gap,
    radius,
    pad,
    fonts,
    subtitleLines,
    subtitleLineHeight,
    chip,
    formula,
    values,
    valueRows,
    valueRowHeight,
    subtitle,
    title,
    result,
    focus,
  }
}

export function overlaps(a: Rect, b: Rect, margin = 0) {
  return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin
}
export function inside(a: Rect, b: Rect) {
  return a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h
}

export type Measure = (text: string) => number

/** Greedy word wrap by measured width. Words longer than a line are kept whole (they are clipped by the caller). */
export function wrapLines(measure: Measure, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? line + ' ' + w : w
    if (!line || measure(next) <= maxWidth) line = next
    else {
      lines.push(line)
      line = w
    }
  }
  if (line) lines.push(line)
  return lines
}

/** Balanced wrap: the same number of lines as the greedy wrap, with line widths as even as possible. */
export function balancedLines(measure: Measure, text: string, maxWidth: number): string[] {
  const greedy = wrapLines(measure, text, maxWidth)
  if (greedy.length < 2) return greedy
  let lo = maxWidth * 0.4,
    hi = maxWidth
  let best = greedy
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2
    const lines = wrapLines(measure, text, mid)
    if (lines.length <= greedy.length && lines.every((l) => measure(l) <= maxWidth)) {
      best = lines
      hi = mid
    } else lo = mid
  }
  return best
}

/**
 * Split a subtitle sentence into on-screen pages of at most `maxLines` lines. Long sentences become
 * several pages shown one after another; pages break at punctuation when possible.
 */
export function subtitlePages(measure: Measure, text: string, maxWidth: number, maxLines = 2): string[][] {
  const lines = wrapLines(measure, text, maxWidth)
  if (lines.length <= maxLines) return [balancedLines(measure, text, maxWidth)]
  const pageCount = Math.ceil(lines.length / maxLines)
  const words = text.trim().split(/\s+/)
  // Choose page breaks near equal shares of characters, preferring words that end a clause.
  const pages: string[][] = []
  let start = 0
  for (let p = 0; p < pageCount; p++) {
    const remainingPages = pageCount - p
    if (remainingPages === 1) {
      pages.push(...fitPage(measure, words.slice(start).join(' '), maxWidth, maxLines))
      break
    }
    const rest = words.slice(start)
    const target = rest.join(' ').length / remainingPages
    let best = -1,
      bestScore = Infinity,
      len = 0
    for (let i = 0; i < rest.length - 1; i++) {
      len += rest[i].length + 1
      const candidate = rest.slice(0, i + 1).join(' ')
      if (wrapLines(measure, candidate, maxWidth).length > maxLines) break
      const clause = /[,;:.!?)]$/.test(rest[i]) ? 0.55 : 1
      const score = Math.abs(len - target) * clause
      if (score < bestScore) (bestScore = score), (best = i)
    }
    if (best < 0) best = 0
    pages.push(balancedLines(measure, rest.slice(0, best + 1).join(' '), maxWidth))
    start += best + 1
  }
  return pages.filter((p) => p.length)
}

function fitPage(measure: Measure, text: string, maxWidth: number, maxLines: number): string[][] {
  const lines = wrapLines(measure, text, maxWidth)
  if (lines.length <= maxLines) return [balancedLines(measure, text, maxWidth)]
  const out: string[][] = []
  for (let i = 0; i < lines.length; i += maxLines) out.push(lines.slice(i, i + maxLines))
  return out
}

/** Which page of a subtitle cue is showing at time T (pages share the cue's time in proportion to their length). */
export function pageAt(pages: string[][], start: number, end: number, T: number): number {
  if (pages.length <= 1) return 0
  const lens = pages.map((p) => Math.max(1, p.join(' ').length))
  const total = lens.reduce((a, b) => a + b, 0)
  let t = start
  for (let i = 0; i < pages.length; i++) {
    t += ((end - start) * lens[i]) / total
    if (T < t) return i
  }
  return pages.length - 1
}

/** Cut a single line to fit a width, adding an ellipsis. */
export function ellipsize(measure: Measure, text: string, maxWidth: number): string {
  if (measure(text) <= maxWidth) return text
  let lo = 0,
    hi = text.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (measure(text.slice(0, mid).trimEnd() + '…') <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return text.slice(0, lo).trimEnd() + '…'
}
