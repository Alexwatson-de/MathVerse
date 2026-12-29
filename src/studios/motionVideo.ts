import {
  BufferTarget,
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  CanvasSource,
  canEncodeVideo,
} from 'mediabunny'
export async function encoder(canvas: HTMLCanvasElement, mp4: boolean, fps: number) {
  const target = new BufferTarget(),
    format = mp4 ? new Mp4OutputFormat() : new WebMOutputFormat()
  const codec = mp4 ? 'avc' : 'vp9',
    bitrate = 4_000_000
  if (!(await canEncodeVideo(codec, { width: canvas.width, height: canvas.height, bitrate, frameRate: fps })))
    throw Error('Codec unavailable. Choose PNG or GIF instead.')
  const output = new Output({ format, target }),
    source = new CanvasSource(canvas, { codec, bitrate })
  output.addVideoTrack(source, { frameRate: fps })
  await output.start()
  return {
    push: (frame: number) => source.add(frame / fps, 1 / fps),
    abort: () => output.cancel(),
    finish: async () => {
      await output.finalize()
      return new Blob([target.buffer!], { type: format.mimeType })
    },
  }
}
