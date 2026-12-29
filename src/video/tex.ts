// KaTeX formulas rasterized for a canvas: KaTeX HTML inside an SVG <foreignObject>, with the
// KaTeX stylesheet inlined and only the fonts the formula uses embedded as data: URLs, so the
// SVG image is self-contained (an SVG used as an image may not load anything external).
// Works in dev and production: the CSS comes in through ?raw and each woff2 file is a lazily
// loaded ?inline chunk, all inside the video renderer's own lazily loaded chunk.
import katex from 'katex'
import katexCss from 'katex/dist/katex.min.css?raw'
import { texFallbackText } from './texText'

export { texFallbackText }

const fontFiles = import.meta.glob('../../node_modules/katex/dist/fonts/*.woff2', {
  query: '?inline',
  import: 'default',
  exhaustive: true,
}) as Record<string, () => Promise<string>>

/** File stem (e.g. "KaTeX_Main-Regular") → loader of its data: URL. */
const fontLoaders = new Map(Object.entries(fontFiles).map(([path, load]) => [path.split('/').pop()!.replace(/\.woff2$/, ''), load]))
const fontUrls = new Map<string, Promise<string>>()
const fontUrl = (stem: string) => {
  let p = fontUrls.get(stem)
  if (!p) fontUrls.set(stem, (p = fontLoaders.get(stem)!()))
  return p
}

/** The KaTeX stylesheet without its @font-face rules (they point at relative font URLs). */
const baseCss = katexCss.replace(/@font-face\{[^}]*\}/g, '')

type FontKey = { family: string; weight: 400 | 700; style: 'normal' | 'italic'; stem: string }
const fontKeys: FontKey[] = [...fontLoaders.keys()].map((stem) => {
  const [family, variant] = stem.split('-')
  return { family, weight: /Bold/.test(variant) ? 700 : 400, style: /Italic/.test(variant) ? 'italic' : 'normal', stem }
})

async function fontFaces(stems: Iterable<string>) {
  const rules = await Promise.all(
    [...stems].map(async (stem) => {
      const k = fontKeys.find((f) => f.stem === stem)!
      return `@font-face{font-family:${k.family};font-style:${k.style};font-weight:${k.weight};font-display:block;src:url(${await fontUrl(stem)}) format("woff2")}`
    }),
  )
  return rules.join('')
}

let documentFonts: Promise<void> | null = null
/** Install the KaTeX CSS and every KaTeX font in this document once, so formulas can be measured. */
function installDocumentFonts(): Promise<void> {
  documentFonts ??= (async () => {
    const style = document.createElement('style')
    style.id = 'mv-video-katex'
    style.textContent = baseCss + (await fontFaces(fontLoaders.keys()))
    document.head.append(style)
    await Promise.all(
      fontKeys.map((k) => document.fonts.load(`${k.style} ${k.weight} 20px ${k.family}`).catch(() => [])),
    )
  })()
  return documentFonts
}

/** The font file a rendered element uses, from its computed style. */
function stemOf(cs: CSSStyleDeclaration): string | null {
  const family = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '')
  if (!family.startsWith('KaTeX_')) return null
  const bold = (parseInt(cs.fontWeight) || 400) >= 600
  const italic = cs.fontStyle === 'italic' || cs.fontStyle === 'oblique'
  const pick = (v: string) => (fontLoaders.has(`${family}-${v}`) ? `${family}-${v}` : null)
  return pick(bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular') ?? pick('Regular') ?? pick(italic ? 'Italic' : 'Bold')
}

export type TexOptions = { fontPx: number; color: string }
const cache = new Map<string, Promise<HTMLCanvasElement | null>>()
let tainted: boolean | null = null

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.decoding = 'sync'
    img.onload = () => resolve(img)
    img.onerror = () => reject(Error('Formula image failed to load'))
    img.src = src
  })
}

async function rasterize(tex: string, opts: TexOptions): Promise<HTMLCanvasElement | null> {
  if (tainted) return null
  await installDocumentFonts()
  const html = katex.renderToString(tex, { output: 'html', throwOnError: false, strict: 'ignore', displayMode: false, maxExpand: 500, maxSize: 8 })
  // 1. Lay out in a hidden node to measure it and find the fonts it uses.
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText = `position:fixed;left:-20000px;top:0;display:inline-block;white-space:nowrap;line-height:1.2;font-size:${opts.fontPx}px;color:${opts.color};padding:${Math.ceil(opts.fontPx * 0.18)}px ${Math.ceil(opts.fontPx * 0.12)}px;contain:layout`
  box.innerHTML = html
  document.body.append(box)
  try {
    await document.fonts.ready
    const rect = box.getBoundingClientRect()
    const width = Math.ceil(rect.width),
      height = Math.ceil(rect.height)
    if (width < 2 || height < 2) return null
    const stems = new Set<string>()
    for (const el of box.querySelectorAll<HTMLElement>('*')) {
      if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())) continue
      const stem = stemOf(getComputedStyle(el))
      if (stem) stems.add(stem)
    }
    box.style.position = box.style.left = box.style.top = ''
    const xhtml = new XMLSerializer().serializeToString(box)
    // 2. A self-contained SVG with the stylesheet and the used fonts embedded.
    const css = baseCss + (await fontFaces(stems))
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml"><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${xhtml}</div>` +
      `</foreignObject></svg>`
    const img = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
    try {
      await img.decode()
    } catch {
      /* already decoded */
    }
    // 3. Rasterize; Safari (and old Chromium) taint canvases that draw foreignObject → fall back to text.
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: false })!
    ctx.drawImage(img, 0, 0)
    try {
      ctx.getImageData(0, 0, 1, 1)
      tainted = false
    } catch {
      tainted = true
      return null
    }
    return canvas
  } finally {
    box.remove()
  }
}

/**
 * A KaTeX formula as an image for canvas drawing (width/height in pixels at `fontPx`), or null when the
 * browser cannot rasterize it untainted – draw `texFallbackText(tex)` instead.
 */
export function texImage(tex: string, opts: TexOptions): Promise<HTMLCanvasElement | null> {
  const key = `${opts.fontPx}|${opts.color}|${tex}`
  let p = cache.get(key)
  if (!p) {
    p = rasterize(tex, opts).catch((e) => {
      console.warn('Formula rasterization failed:', tex, e)
      return null
    })
    cache.set(key, p)
  }
  return p
}

/** Whether formulas can be drawn as images in this browser (false after a tainted canvas was detected). */
export async function canRasterizeTex(): Promise<boolean> {
  if (tainted === null) await texImage('x', { fontPx: 16, color: '#ffffff' })
  return tainted === false
}

export function clearTexCache() {
  cache.clear()
}
