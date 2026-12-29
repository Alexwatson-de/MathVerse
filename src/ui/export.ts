import type { Plot } from '../engine/types'
import type { Project } from '../project'
export function download(data: Blob | string, name: string, type = 'text/plain') {
  const a = document.createElement('a')
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data)
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
export function svgData(el: SVGSVGElement) {
  const style = getComputedStyle(el)
  const clone = el.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  return new XMLSerializer()
    .serializeToString(clone)
    .replace(/var\((--[a-zA-Z0-9-]+)\)/g, (_, v) => style.getPropertyValue(v).trim())
}
export async function drawGraph(el: SVGSVGElement, c: HTMLCanvasElement) {
  const url = URL.createObjectURL(new Blob([svgData(el)], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height)
  } finally {
    URL.revokeObjectURL(url)
  }
}
export async function exportFile(p: Project, plots: Plot[], ext: string) {
  const name = p.name + '.' + ext
  if (ext === 'json') return download(JSON.stringify(p, null, 2), name, 'application/json')
  if (ext === 'tex')
    return download(
      plots
        .filter((q) => !q.error)
        .map((q) => `\\[${q.tex}\\]`)
        .join('\n'),
      name,
    )
  if (ext === 'csv') {
    const qs = plots.filter((q) => q.visible && q.kind === 'cartesian')
    if (!qs.length) throw Error('Add a visible Cartesian function first.')
    const { xmin, xmax } = p.bounds
    return download(
      [
        'x,' + qs.map((_, i) => `y${i + 1}`).join(','),
        ...Array.from({ length: 501 }, (_, i) => {
          const x = xmin + ((xmax - xmin) * i) / 500
          return [x, ...qs.map((q) => q.value(x))].map((n) => (isFinite(n) ? n : '')).join(',')
        }),
      ].join('\n'),
      name,
      'text/csv',
    )
  }
  const space = document.querySelector<HTMLCanvasElement>('.mv-space canvas')
  if (space && ext === 'png') {
    const out = document.createElement('canvas')
    out.width = space.width
    out.height = space.height
    const ctx = out.getContext('2d')!
    ctx.fillStyle = getComputedStyle(space).getPropertyValue('--bg')
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.drawImage(space, 0, 0)
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r))
    if (!blob) throw Error('3D snapshot failed')
    return download(blob, name)
  }
  const el = document.querySelector<SVGSVGElement>('svg.plot')
  if (!el) throw Error('Open a 2D graph first.')
  if (ext === 'svg') return download(svgData(el), name, 'image/svg+xml')
  const c = document.createElement('canvas')
  c.width = el.clientWidth * 2
  c.height = el.clientHeight * 2
  await drawGraph(el, c)
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r))
  if (!blob) throw Error('PNG rendering failed.')
  download(blob, name)
}
