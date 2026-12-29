import type { ReactElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { zipSync } from 'three/addons/libs/fflate.module.js'
import { drawGraph, download } from '../ui/export'
import { end } from './motion'

// Isolate the snapshot from preview interactions, resizing and trace marks.
export async function sequence(
  frame: (t: number) => ReactElement,
  name: string,
  count: number,
  signal: AbortSignal,
  progress: (n: number) => void,
  format: string,
  fps: number,
) {
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-2000px;top:0;width:800px;height:500px'
  host.inert = true
  document.body.append(host)
  const root = createRoot(host)
  const canvas = document.createElement('canvas')
  canvas.width = format === 'gif' ? 800 : 1280
  canvas.height = format === 'gif' ? 500 : 800
  const files: Record<string, Uint8Array> = {}
  let size = 0
  const gif =
    format === 'gif'
      ? new Worker(new URL('./motionGif.worker.ts', import.meta.url), { type: 'module' })
      : null
  let video: Awaited<ReturnType<typeof import('./motionVideo').encoder>> | undefined
  try {
    if (format === 'webm' || format === 'mp4')
      video = await (await import('./motionVideo')).encoder(canvas, format === 'mp4', fps)
    // Half-open interval: don't duplicate the first pose at the loop seam.
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted()
      flushSync(() => root.render(frame((i * end) / count)))
      const svg = host.querySelector<SVGSVGElement>('svg.plot')
      if (!svg) throw Error('Graph rendering failed.')
      await drawGraph(svg, canvas)
      if (video) {
        await video.push(i)
        progress(i + 1)
        continue
      }
      if (gif) {
        const { width, height } = canvas,
          pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
        const delay = (Math.round((100 * (i + 1)) / fps) - Math.round((100 * i) / fps)) * 10
        const result = await new Promise<Blob | null>((resolve, reject) => {
          gif.onmessage = (e) => resolve(e.data)
          gif.onerror = () => reject(Error('GIF encoding failed'))
          gif.postMessage({ width, height, delay, pixels, final: i === count - 1 }, [pixels.buffer])
        })
        signal.throwIfAborted()
        if (result) download(result, name + '.gif')
        progress(i + 1)
        continue
      }
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!png) throw Error('PNG encoding failed.')
      size += png.size
      if (size > 80 * 1024 ** 2)
        throw Error('Sequence exceeds 80 MB. Shorten the clip or lower the frame rate.')
      files[`frame-${String(i).padStart(4, '0')}.png`] = new Uint8Array(await png.arrayBuffer())
      signal.throwIfAborted()
      progress(i + 1)
    }
    if (gif) return
    if (video) {
      const result = await video.finish()
      video = undefined
      signal.throwIfAborted()
      download(result, name + '.' + format)
      return
    }
    const archive = zipSync(files, { level: 0 })
    download(new Blob([archive.slice()], { type: 'application/zip' }), name + '.zip')
  } finally {
    gif?.terminate()
    if (video) void video.abort().catch(() => {})
    root.unmount()
    host.remove()
  }
}
