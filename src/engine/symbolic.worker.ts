import { compute } from './symbolic'

self.onmessage = ({ data }: MessageEvent<string>) => {
  self.postMessage(compute(data))
}
