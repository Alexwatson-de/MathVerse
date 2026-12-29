// Video overlay: title card, step chip, formula card, key values, subtitles, result card and the
// scene's 3D text labels, painted over a rendered 3D frame. Everything is a pure function of
// lesson time T, so every frame can be rendered independently and exactly.
import type { Camera, Object3D } from 'three'
import { Vector3 } from 'three'
import type { Frame, Readout } from '../concepts/types'
import { niceNumber } from '../lessons/present'
import { smoothstep, stateAt, type CompiledScene, type LessonState, type LessonTimeline, type SubtitleCue } from '../lessons/compile'
import { balancedLines, ellipsize, overlaps, pageAt, subtitlePages, wrapLines, type Rect, type VideoLayout } from './layout'
import { texFallbackText } from './texText'

export const theme = {
  background: '#0d1015',
  card: 'rgba(17, 21, 28, 0.84)',
  cardBorder: 'rgba(255, 255, 255, 0.09)',
  subtitleBox: 'rgba(9, 11, 15, 0.8)',
  accent: '#4ce7c2',
  text: '#e8edf5',
  muted: '#9aa4b4',
  faint: '#6f7a8b',
  sans: '"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  serif: 'Georgia, "Times New Roman", serif',
}

/** Cross-fade time between scenes, seconds. */
export const FADE = 0.35

export type ScreenLabel = { text: string; x: number; y: number; kind: 'label' | 'axis'; opacity: number }
/** Formula images keyed by TeX source (rasterized at layout.fonts.formula); null → Unicode fallback. */
export type OverlayAssets = { formulas: Map<string, CanvasImageSource & { width: number; height: number } | null> }
export type OverlayOptions = { subtitles: boolean; labels?: boolean }
export type OverlayState = { T: number; timeline: LessonTimeline; lesson: LessonState; labels: ScreenLabel[] }
export type OverlayReport = { cards: Rect[]; subtitle: Rect | null; labelsDrawn: Rect[]; labelsSkipped: number }

const world = new Vector3()

/** Screen positions of the scene's CSS2D text labels (class 'label' or 'axis') that are visible and in front of the camera. */
export function projectLabels(root: Object3D, camera: Camera, width: number, height: number): ScreenLabel[] {
  const out: ScreenLabel[] = []
  root.traverseVisible((o) => {
    const el = (o as Object3D & { isCSS2DObject?: boolean; element?: HTMLElement }).element
    if (!(o as { isCSS2DObject?: boolean }).isCSS2DObject || !el) return
    const kind = el.classList.contains('axis') ? 'axis' : el.classList.contains('label') ? 'label' : null
    if (!kind || el.style.display === 'none' || el.hidden) return
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text) return
    o.getWorldPosition(world).project(camera)
    if (world.z < -1 || world.z > 1) return
    const opacity = el.style.opacity === '' ? 1 : Math.max(0, Math.min(1, +el.style.opacity || 0))
    if (opacity < 0.05) return
    out.push({ text, x: ((world.x + 1) / 2) * width, y: ((1 - world.y) / 2) * height, kind, opacity })
  })
  return out
}

// ——— value formatting ———

const approxKinds = new Set(['numerical', 'simulation', 'measured'])

/** Same precision rules as the app's panels (lessons/present.ts): "19.06 m/s", "≈ 2.15 s", "52°", "1.25×10⁻⁵";
 *  float noise shows as zero, trailing zeros are dropped; string values pass through. */
export function formatReadout(r: Readout): string {
  const v = typeof r.value === 'string' ? r.value : niceNumber(r.value, r.digits ?? 3)
  const unit = r.unit ? (/^[°%′″]/.test(r.unit) ? r.unit : ' ' + r.unit) : ''
  return (approxKinds.has(r.kind) && typeof r.value === 'number' ? '≈ ' : '') + v + unit
}

// ——— drawing helpers ———

type Ctx = CanvasRenderingContext2D
const font = (weight: number, px: number, family = theme.sans, style = '') => `${style ? style + ' ' : ''}${weight} ${Math.round(px)}px ${family}`
function setFont(ctx: Ctx, f: string) {
  if (ctx.font !== f) ctx.font = f
}
const measurer = (ctx: Ctx, f: string) => (s: string) => {
  setFont(ctx, f)
  return ctx.measureText(s).width
}

function roundRect(ctx: Ctx, r: Rect, radius: number) {
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(r.x, r.y, r.w, r.h, radius)
  else {
    const k = Math.min(radius, r.w / 2, r.h / 2)
    ctx.moveTo(r.x + k, r.y)
    ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, k)
    ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, k)
    ctx.arcTo(r.x, r.y + r.h, r.x, r.y, k)
    ctx.arcTo(r.x, r.y, r.x + r.w, r.y, k)
    ctx.closePath()
  }
}

function panel(ctx: Ctx, r: Rect, radius: number, fill = theme.card, border = theme.cardBorder) {
  roundRect(ctx, r, radius)
  ctx.fillStyle = fill
  ctx.fill()
  if (border) {
    ctx.lineWidth = 1
    ctx.strokeStyle = border
    ctx.stroke()
  }
}

function text(ctx: Ctx, s: string, x: number, y: number, f: string, color: string, align: CanvasTextAlign = 'left') {
  setFont(ctx, f)
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(s, x, y)
}

function tag(ctx: Ctx, s: string, x: number, y: number, px: number, color = theme.accent, align: CanvasTextAlign = 'left') {
  setFont(ctx, font(650, px))
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
  const spaced = s.toUpperCase()
  const spacing = ctx as { letterSpacing?: string }
  const hasSpacing = typeof spacing.letterSpacing === 'string'
  if (hasSpacing) spacing.letterSpacing = `${(px * 0.09).toFixed(1)}px`
  ctx.fillText(spaced, x, y)
  if (hasSpacing) spacing.letterSpacing = '0px'
}

type Img = CanvasImageSource & { width: number; height: number }

// ——— per-scene card content ———

type Card = { rect: Rect; draw: (ctx: Ctx, alpha: number) => void }

function sceneFrames(tl: LessonTimeline, s: CompiledScene) {
  const model = tl.models.get(s.modelKey)!
  return { start: model.at(s.from), end: stateAt(tl, Math.max(s.start, s.end - 1e-6)).frame }
}
const frameCache = new WeakMap<LessonTimeline, Map<number, { start: Frame; end: Frame }>>()
function framesOf(tl: LessonTimeline, s: CompiledScene) {
  let m = frameCache.get(tl)
  if (!m) frameCache.set(tl, (m = new Map()))
  let f = m.get(s.index)
  if (!f) m.set(s.index, (f = sceneFrames(tl, s)))
  return f
}

function chipCard(ctx: Ctx, L: VideoLayout, tl: LessonTimeline, s: CompiledScene): Card | null {
  if (s.kind === 'intro') return null
  const px = L.fonts.chip
  const step = `${s.index + 1} / ${tl.scenes.length}`
  const mStep = measurer(ctx, font(600, px, theme.mono))(step)
  const sep = '  ·  '
  const mSep = measurer(ctx, font(500, px))(sep)
  const padX = Math.round(px * 0.85)
  const title = ellipsize(measurer(ctx, font(600, px)), s.title, L.chip.w - padX * 2 - mStep - mSep)
  const w = Math.ceil(padX * 2 + mStep + mSep + measurer(ctx, font(600, px))(title))
  const rect = { x: L.chip.x, y: L.chip.y, w: Math.min(w, L.chip.w), h: L.chip.h }
  return {
    rect,
    draw(ctx) {
      panel(ctx, rect, rect.h / 2, 'rgba(13, 16, 21, 0.84)')
      const y = rect.y + rect.h / 2 + px * 0.36
      text(ctx, step, rect.x + padX, y, font(600, px, theme.mono), theme.accent)
      text(ctx, sep, rect.x + padX + mStep, y, font(500, px), theme.faint)
      text(ctx, title, rect.x + padX + mStep + mSep, y, font(600, px), theme.text)
    },
  }
}

/** A formula image (or its Unicode fallback) fitted into a box; returns its drawn size and a painter. */
function formulaBlock(ctx: Ctx, tex: string, assets: OverlayAssets, maxW: number, maxH: number, px: number) {
  const img = assets.formulas.get(tex) as Img | null | undefined
  if (img) {
    const k = Math.min(1, maxW / img.width, maxH / img.height)
    const w = img.width * k,
      h = img.height * k
    return { w, h, paint: (x: number, y: number) => ctx.drawImage(img, x, y, w, h) }
  }
  const f = font(400, px, theme.serif, 'italic')
  const m = measurer(ctx, f)
  let lines = wrapLines(m, texFallbackText(tex), maxW)
  const lh = px * 1.3
  const maxLines = Math.max(1, Math.floor(maxH / lh))
  if (lines.length > maxLines) lines = [...lines.slice(0, maxLines - 1), ellipsize(m, lines.slice(maxLines - 1).join(' '), maxW)]
  const w = Math.min(maxW, Math.max(...lines.map(m)))
  const h = lines.length * lh
  return {
    w,
    h,
    paint: (x: number, y: number) => lines.forEach((l, i) => text(ctx, l, x, y + px * 1.02 + i * lh, f, theme.text)),
  }
}

function formulaCard(ctx: Ctx, L: VideoLayout, s: CompiledScene, assets: OverlayAssets): Card | null {
  if (!s.formula || s.kind !== 'explain') return null
  const pad = L.pad
  const b = formulaBlock(ctx, s.formula, assets, L.formula.w - pad * 2, L.formula.h - pad * 2, L.fonts.formula)
  const rect = { x: L.formula.x, y: L.formula.y, w: Math.ceil(b.w + pad * 2), h: Math.ceil(b.h + pad * 2) }
  if (L.aspect === '9:16') rect.x = L.formula.x + (L.formula.w - rect.w) / 2
  return {
    rect,
    draw(ctx) {
      panel(ctx, rect, L.radius)
      b.paint(rect.x + pad, rect.y + pad)
    },
  }
}

function valuesCard(ctx: Ctx, L: VideoLayout, s: CompiledScene, frame: Frame, start: Frame): Card | null {
  const rows = s.keyValues
    .map((label) => frame.values.find((v) => v.label === label))
    .filter((r): r is Readout => !!r)
    .slice(0, L.valueRows)
  if (!rows.length) return null
  const pad = L.pad,
    rowH = L.valueRowHeight,
    head = Math.round(L.fonts.tag * 1.6)
  const rect = { x: L.values.x, y: L.values.y, w: L.values.w, h: pad * 2 + head + rows.length * rowH }
  const labelF = font(500, L.fonts.label),
    valueF = font(600, L.fonts.value, theme.mono)
  const mLabel = measurer(ctx, labelF),
    mValue = measurer(ctx, valueF)
  const cells = rows.map((r) => {
    const value = formatReadout(r)
    const before = start.values.find((v) => v.label === r.label)
    const changed = !!r.emphasis || (before !== undefined && formatReadout(before) !== value)
    let vText = value
    const maxValue = rect.w - pad * 2 - Math.min(mLabel(r.label), rect.w * 0.34) - L.gap
    if (mValue(vText) > maxValue) vText = ellipsize(mValue, value, maxValue)
    const label = ellipsize(mLabel, r.label, rect.w - pad * 2 - mValue(vText) - L.gap)
    return { label, value: vText, changed }
  })
  return {
    rect,
    draw(ctx) {
      panel(ctx, rect, L.radius)
      tag(ctx, 'Key values', rect.x + pad, rect.y + pad + L.fonts.tag * 0.95, L.fonts.tag, theme.faint)
      cells.forEach((c, i) => {
        const top = rect.y + pad + head + i * rowH
        const base = top + rowH / 2 + L.fonts.value * 0.36
        if (i > 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.06)'
          ctx.fillRect(rect.x + pad, top, rect.w - pad * 2, 1)
        }
        text(ctx, c.label, rect.x + pad, base, labelF, theme.muted)
        text(ctx, c.value, rect.x + rect.w - pad, base, valueF, c.changed ? theme.accent : theme.text, 'right')
      })
    },
  }
}

function fitLines(m: (s: string) => number, s: string, maxW: number, maxLines: number) {
  const lines = balancedLines(m, s, maxW)
  if (lines.length <= maxLines) return lines
  const keep = wrapLines(m, s, maxW)
  return [...keep.slice(0, maxLines - 1), ellipsize(m, keep.slice(maxLines - 1).join(' '), maxW)]
}

function resultCard(ctx: Ctx, L: VideoLayout, tl: LessonTimeline, s: CompiledScene, assets: OverlayAssets): Card | null {
  if (s.kind !== 'result') return null
  const script = tl.script
  const box = L.result
  const pad = L.pad
  const tex = script.resultFormula || s.formula
  for (let scale = 1; ; scale *= 0.9) {
    const tagPx = L.fonts.tag,
      bodyPx = L.fonts.body * scale,
      smallPx = L.fonts.small * scale
    const innerW = box.w - pad * 2
    const bodyF = font(600, bodyPx),
      smallF = font(450, smallPx)
    const result = fitLines(measurer(ctx, bodyF), script.result, innerW, 3)
    const app = fitLines(measurer(ctx, smallF), script.application, innerW, 3)
    const fH = tex ? Math.min(L.fonts.formula * 2.6, box.h * 0.3) : 0
    const f = tex ? formulaBlock(ctx, tex, assets, innerW, fH, L.fonts.formula * scale) : null
    const gap = Math.round(L.gap * 0.9)
    const h = pad * 2 + tagPx * 1.5 + result.length * bodyPx * 1.32 + (f ? gap + f.h : 0) + gap * 1.4 + tagPx * 1.5 + app.length * smallPx * 1.4
    if (h > box.h && scale > 0.6) continue
    const rect = { x: box.x, y: box.y, w: box.w, h: Math.min(box.h, Math.ceil(h)) }
    return {
      rect,
      draw(ctx) {
        panel(ctx, rect, L.radius)
        ctx.fillStyle = theme.accent
        ctx.fillRect(rect.x, rect.y + L.radius, 3, rect.h - L.radius * 2)
        let y = rect.y + pad + tagPx
        tag(ctx, 'Result', rect.x + pad, y, tagPx)
        y += tagPx * 0.5
        for (const l of result) {
          y += bodyPx * 1.32
          text(ctx, l, rect.x + pad, y - bodyPx * 0.3, bodyF, theme.text)
        }
        if (f) {
          y += gap
          f.paint(rect.x + pad, y)
          y += f.h
        }
        y += gap * 1.4 + tagPx
        tag(ctx, 'Where it’s used', rect.x + pad, y, tagPx, theme.faint)
        y += tagPx * 0.5
        for (const l of app) {
          y += smallPx * 1.4
          text(ctx, l, rect.x + pad, y - smallPx * 0.38, smallF, theme.muted)
        }
      },
    }
  }
}

function titleCard(ctx: Ctx, L: VideoLayout, tl: LessonTimeline, s: CompiledScene, assets: OverlayAssets): Card | null {
  if (s.kind !== 'intro') return null
  const script = tl.script
  const box = L.title
  const pad = Math.round(L.pad * 1.6)
  for (let scale = 1; ; scale *= 0.9) {
    const titlePx = L.fonts.title * scale,
      bodyPx = L.fonts.body * scale,
      tagPx = L.fonts.tag
    const innerW = box.w - pad * 2
    const titleF = font(700, titlePx),
      leadF = font(450, bodyPx),
      qF = font(600, bodyPx)
    const title = fitLines(measurer(ctx, titleF), script.title, innerW, 2)
    const lead = fitLines(measurer(ctx, leadF), script.lead, innerW, 4)
    const q = fitLines(measurer(ctx, qF), script.question, innerW, 3)
    const tex = s.formula ?? script.formula
    const f = formulaBlock(ctx, tex, assets, innerW, L.fonts.formula * 2.4, L.fonts.formula * scale)
    const gap = L.gap
    const h = pad * 2 + tagPx * 1.4 + gap + title.length * titlePx * 1.15 + gap * 1.2 + lead.length * bodyPx * 1.4 + gap * 1.2 + q.length * bodyPx * 1.4 + gap * 1.4 + f.h
    if (h > box.h && scale > 0.55) continue
    const rh = Math.min(box.h, Math.ceil(h))
    const rect = { x: box.x, y: box.y + (box.h - rh) / 2, w: box.w, h: rh }
    const cx = rect.x + rect.w / 2
    return {
      rect,
      draw(ctx) {
        panel(ctx, rect, L.radius * 1.4, 'rgba(13, 16, 21, 0.86)')
        let y = rect.y + pad + tagPx
        tag(ctx, 'MathVerse lesson', cx, y, tagPx, theme.accent, 'center')
        y += gap
        for (const l of title) {
          y += titlePx * 1.15
          text(ctx, l, cx, y - titlePx * 0.22, titleF, '#ffffff', 'center')
        }
        y += gap * 1.2
        for (const l of lead) {
          y += bodyPx * 1.4
          text(ctx, l, cx, y - bodyPx * 0.4, leadF, theme.text, 'center')
        }
        y += gap * 1.2
        for (const l of q) {
          y += bodyPx * 1.4
          text(ctx, l, cx, y - bodyPx * 0.4, qF, theme.accent, 'center')
        }
        y += gap * 1.4
        f.paint(cx - f.w / 2, y)
      },
    }
  }
}

function sceneCards(ctx: Ctx, L: VideoLayout, tl: LessonTimeline, s: CompiledScene, frame: Frame, assets: OverlayAssets): Card[] {
  const { start } = framesOf(tl, s)
  const result = resultCard(ctx, L, tl, s, assets)
  let values = valuesCard(ctx, L, s, frame, start)
  if (result && values && overlaps(result.rect, values.rect)) {
    // Portrait result scene: the key values move below the result card, or are left out when there is no room.
    const dy = result.rect.y + result.rect.h + L.gap - values.rect.y
    // (the card's painter reads its rect object, so moving the rect moves the drawing)
    if (values.rect.y + dy + values.rect.h <= L.subtitle.y - L.gap) values.rect.y += dy
    else values = null
  }
  return [chipCard(ctx, L, tl, s), formulaCard(ctx, L, s, assets), values, result].filter((c): c is Card => !!c)
}

// ——— subtitles ———

const pageCache = new Map<string, string[][]>()
/** The cue to show at T: the current one, or the previous one through the short pause between sentences. */
export function subtitleAt(lesson: LessonState, T: number): SubtitleCue | null {
  if (lesson.subtitle) return lesson.subtitle
  const subs = lesson.scene.subtitles
  for (let i = subs.length - 1; i >= 0; i--) {
    const c = subs[i]
    if (c.end <= T) {
      const next = subs[i + 1]
      return T - c.end < 0.6 && (!next || next.start > T) ? c : null
    }
  }
  return null
}

function subtitleBox(ctx: Ctx, L: VideoLayout, cue: SubtitleCue, T: number) {
  const px = L.fonts.subtitle
  const f = font(600, px)
  const padX = Math.round(px * 0.7)
  const maxW = L.subtitle.w - padX * 2
  const key = `${L.width}x${L.height}|${cue.text}`
  let pages = pageCache.get(key)
  if (!pages) {
    pages = subtitlePages(measurer(ctx, f), cue.text, maxW, L.subtitleLines)
    if (pageCache.size > 400) pageCache.clear()
    pageCache.set(key, pages)
  }
  const lines = pages[pageAt(pages, cue.start, cue.end, T)] ?? []
  if (!lines.length) return null
  const m = measurer(ctx, f)
  const w = Math.min(L.subtitle.w, Math.ceil(Math.max(...lines.map(m)) + padX * 2))
  const padY = Math.round((L.subtitle.h - L.subtitleLines * L.subtitleLineHeight) / 2)
  const h = lines.length * L.subtitleLineHeight + padY * 2
  const rect = { x: L.subtitle.x + (L.subtitle.w - w) / 2, y: L.subtitle.y + L.subtitle.h - h, w, h }
  return {
    rect,
    draw() {
      panel(ctx, rect, Math.round(px * 0.45), theme.subtitleBox, 'rgba(255,255,255,0.06)')
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.6)'
      ctx.shadowBlur = 4
      lines.forEach((l, i) => {
        const y = rect.y + padY + i * L.subtitleLineHeight + L.subtitleLineHeight / 2 + px * 0.36
        text(ctx, l, rect.x + rect.w / 2, y, f, '#ffffff', 'center')
      })
      ctx.restore()
    },
  }
}

// ——— labels ———

function drawLabels(ctx: Ctx, L: VideoLayout, labels: ScreenLabel[], blocked: Rect[]) {
  const drawn: Rect[] = []
  let skipped = 0
  const px = L.fonts.label
  const frame = { x: 2, y: 2, w: L.width - 4, h: L.height - 4 }
  for (const l of labels) {
    const f = l.kind === 'axis' ? font(400, px * 1.2, theme.serif, 'italic') : font(500, px)
    const w = measurer(ctx, f)(l.text)
    const padX = l.kind === 'axis' ? 2 : Math.round(px * 0.5)
    const h = Math.round(px * (l.kind === 'axis' ? 1.5 : 1.65))
    const r = { x: l.x - w / 2 - padX, y: l.y - h / 2, w: w + padX * 2, h }
    const out = r.x < frame.x || r.y < frame.y || r.x + r.w > frame.x + frame.w || r.y + r.h > frame.y + frame.h
    if (out || blocked.some((b) => overlaps(r, b, 2)) || drawn.some((d) => overlaps(r, d, 1))) {
      skipped++
      continue
    }
    ctx.globalAlpha = l.opacity
    if (l.kind === 'label') panel(ctx, r, Math.round(h * 0.3), 'rgba(13, 16, 21, 0.72)', 'rgba(255,255,255,0.1)')
    text(ctx, l.text, l.x, l.y + px * (l.kind === 'axis' ? 0.42 : 0.36), f, l.kind === 'axis' ? '#aeb7c6' : theme.text, 'center')
    ctx.globalAlpha = 1
    drawn.push(r)
  }
  return { drawn, skipped }
}

// ——— the overlay ———

/** Paint the lesson overlay for time T over the already drawn 3D frame. */
export function drawOverlay(ctx: CanvasRenderingContext2D, state: OverlayState, L: VideoLayout, assets: OverlayAssets, opts: OverlayOptions): OverlayReport {
  const { T, timeline: tl, lesson } = state
  const s = lesson.scene
  const local = T - s.start
  const k = s.index > 0 ? smoothstep(local / FADE) : 1
  const layers: { cards: Card[]; alpha: number }[] = []
  if (k < 1) {
    const prev = tl.scenes[s.index - 1]
    layers.push({ cards: sceneCards(ctx, L, tl, prev, framesOf(tl, prev).end, assets), alpha: 1 - k })
  }
  layers.push({ cards: sceneCards(ctx, L, tl, s, lesson.frame, assets), alpha: k })
  // The title card fades in and out over the intro scene.
  const title = titleCard(ctx, L, tl, s, assets)
  const introAlpha = title ? smoothstep(local / 0.5) * smoothstep((s.end - T) / 0.5) : 0
  if (title) layers.push({ cards: [title], alpha: introAlpha })

  const cue = opts.subtitles ? subtitleAt(lesson, T) : null
  const sub = cue ? subtitleBox(ctx, L, cue, T) : null
  const visible = layers.filter((l) => l.alpha > 0.02)
  const cardRects = visible.flatMap((l) => l.cards.map((c) => c.rect))

  const labelReport = opts.labels === false ? { drawn: [], skipped: 0 } : drawLabels(ctx, L, state.labels, [...cardRects, ...(opts.subtitles ? [L.subtitle] : [])])

  ctx.save()
  for (const layer of visible) {
    ctx.globalAlpha = layer.alpha
    for (const c of layer.cards) c.draw(ctx, layer.alpha)
  }
  ctx.restore()
  ctx.globalAlpha = 1
  sub?.draw()
  return { cards: cardRects, subtitle: sub?.rect ?? null, labelsDrawn: labelReport.drawn, labelsSkipped: labelReport.skipped }
}

/** Every TeX string the overlay may draw for this timeline (to rasterize before rendering). */
export function formulasOf(tl: LessonTimeline): string[] {
  const set = new Set<string>()
  for (const s of tl.scenes) {
    if (s.kind === 'intro') set.add(s.formula ?? tl.script.formula)
    else if (s.kind === 'result') {
      const tex = tl.script.resultFormula || s.formula
      if (tex) set.add(tex)
    } else if (s.formula) set.add(s.formula)
  }
  return [...set]
}
