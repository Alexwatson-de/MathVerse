import { GIFEncoder, quantize, applyPalette } from 'gifenc'
const gif = GIFEncoder()
self.onmessage = ({ data: { pixels, width, height, delay, final } }) => {
  const palette = quantize(pixels, 128)
  gif.writeFrame(applyPalette(pixels, palette), width, height, { palette, delay })
  if (final) {
    gif.finish()
    self.postMessage(new Blob([gif.bytes()], { type: 'image/gif' }))
  } else self.postMessage(null)
}
