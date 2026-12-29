import { sample, solid, tangent, tesseract, type V, type Field } from './spaceMath'

const { sin, cos, PI, min, max, abs, hypot } = Math
const tau = 2 * PI
const list = <T>(n: number, f: (u: number) => T) => Array.from({ length: n + 1 }, (_, i) => f(i / n))
const polar = (u: number, r: number, z: number): V => [r * cos(tau * u), r * sin(tau * u), z]
type Body = ReturnType<typeof solid>

export function mesh(f: Field, body?: Body) {
  let low = Infinity,
    high = -Infinity
  const patches: V[][][] = []
  function patch(n: number, m: number, point: (u: number, v: number) => V) {
    patches.push(
      list(m, (v) =>
        list(n, (u) => {
          const p = point(u, v)
          if (Number.isFinite(p[2])) {
            low = min(low, p[2])
            high = max(high, p[2])
          }
          return p
        }),
      ),
    )
  }
  if (!body)
    patch(144, 144, (u, v) => {
      const x = 10 * u - 5,
        y = 10 * v - 5
      return [x, y, sample(f, x, y)]
    })
  else {
    const { box, ring, name, r, h, w, d } = body
    if (box) {
      for (const side of [-0.5, 0.5]) {
        patch(16, 16, (u, v) => [w * side, d * (u - 0.5), h * (v - 0.5)])
        patch(16, 16, (u, v) => [w * (u - 0.5), d * side, h * (v - 0.5)])
        patch(16, 16, (u, v) => [w * (u - 0.5), d * (v - 0.5), h * side])
      }
    } else if (ring) patch(128, 64, (u, v) => polar(u, w + r * cos(tau * v), r * sin(tau * v)))
    else if (name === 'Sphere') patch(112, 72, (u, v) => polar(u, r * sin(PI * v), -r * cos(PI * v)))
    else {
      const cone = name === 'Cone'
      patch(112, 48, (u, v) => polar(u, cone ? r * (1 - v) : r, h * (v - 0.5)))
      patch(112, 24, (u, v) => polar(u, r * v, -h / 2))
      if (!cone) patch(112, 24, (u, v) => polar(u, r * v, h / 2))
    }
  }
  return { patches, low, high }
}

type Scene = {
  yaw: number
  pitch: number
  zoom: number
  x: number
  y: number
  color: string
  alpha: number
  grid: boolean
  axes: boolean
  wire: boolean
  model?: ReturnType<typeof mesh>
  body?: Body
  cut: boolean
  plane?: ReturnType<typeof tangent>
  angle: number
}

export function draw(canvas: HTMLCanvasElement, o: Scene) {
  const ctx = canvas.getContext('2d')
  if (!ctx || !canvas.width || !canvas.height || !canvas.clientWidth) return
  const g = ctx,
    w = canvas.width,
    h = canvas.height,
    px = w / canvas.clientWidth
  const c = cos(o.yaw),
    s = sin(o.yaw),
    a = cos(o.pitch),
    b = sin(o.pitch),
    k = min(w / 16.5, h / 12.6) * o.zoom
  function project([x, y, z]: V) {
    const back = s * x + c * y
    return {
      x: w / 2 + px * o.x + k * (c * x - s * y),
      y: h / 2 + px * o.y - k * (a * z + b * back),
      depth: b * z - a * back,
      z,
    }
  }
  g.clearRect(0, 0, w, h)
  if (o.model) {
    const { low, high, patches } = o.model,
      image = g.createImageData(w, h),
      data = image.data
    const depth = new Float32Array(w * h).fill(-Infinity)
    const rgb = [1, 3, 5].map((i) => parseInt(o.color.slice(i, i + 2), 16))
    const range = high - low || 1
    type P = ReturnType<typeof project>
    // Orthographic barycentrics: u and v also give distances to isolines of the mesh.
    function triangle(A: P, B: P, C: P, i: number, j: number, step: number) {
      const bx = B.x - A.x,
        by = B.y - A.y,
        cx = C.x - A.x,
        cy = C.y - A.y,
        det = bx * cy - by * cx
      if (!(abs(det) > 0.001) || max(A.z, B.z, C.z) - min(A.z, B.z, C.z) > 3) return
      const ux = cy / det,
        uy = -cx / det,
        vx = -by / det,
        vy = bx / det
      const du = B.depth - A.depth,
        dv = C.depth - A.depth
      const nx = k * (ux * du + vx * dv),
        ny = k * (uy * du + vy * dv)
      const light = 0.78 + (0.22 + 0.16 * nx + 0.26 * ny) / hypot(nx, ny, 1)
      const dx = 1 / (px * hypot(ux, uy)),
        dy = 1 / (px * hypot(vx, vy))
      const left = max(0, Math.ceil(min(A.x, B.x, C.x))),
        right = min(w - 1, max(A.x, B.x, C.x))
      const bottom = min(h - 1, max(A.y, B.y, C.y))
      for (let y = max(0, Math.ceil(min(A.y, B.y, C.y))); y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          const u = ux * (x - A.x) + uy * (y - A.y),
            v = vx * (x - A.x) + vy * (y - A.y)
          if (u < 0 || v < 0 || u + v > 1) continue
          const p = y * w + x,
            d = A.depth + du * u + dv * v
          if (depth[p] >= d) continue
          depth[p] = d
          const z = A.z + (B.z - A.z) * u + (C.z - A.z) * v
          const t = high === low ? 1 : (z - low) / range
          const edge = min(abs(((i + step * u + 2) % 4) - 2) * dx, abs(((j + step * v + 2) % 4) - 2) * dy)
          const shade = light * (o.wire ? 0.44 + 0.56 * min(1, edge) : 1)
          data[4 * p] = (144 + (rgb[0] - 144) * t - 49 * sin(PI * t)) * shade
          data[4 * p + 1] = (71 + (rgb[1] - 71) * t) * shade
          data[4 * p + 2] = (252 + (rgb[2] - 252) * t + 28 * sin(PI * t)) * shade
          data[4 * p + 3] = 255 * o.alpha
        }
    }
    for (const rows of patches) {
      let prev = rows[0].map(project)
      for (let j = 1; j < rows.length; j++) {
        const row = rows[j].map(project)
        for (let i = 1; i < row.length; i++) {
          triangle(prev[i - 1], prev[i], row[i - 1], i - 1, j - 1, 1)
          triangle(row[i], row[i - 1], prev[i], i, j, -1)
        }
        prev = row
      }
    }
    g.putImageData(image, 0, 0)
  }
  function line(points: V[], ink: string, width = 1, fill = '', split = -1) {
    g.beginPath()
    points.forEach((p, i) => {
      const { x, y } = project(p)
      if (!i || i === split) g.moveTo(x, y)
      else g.lineTo(x, y)
    })
    if (fill) {
      g.closePath()
      g.fillStyle = fill
      g.fill('evenodd')
    }
    g.strokeStyle = ink
    g.lineWidth = px * width
    g.stroke()
  }
  function dot(p: V, ink: string) {
    const { x, y } = project(p)
    g.beginPath()
    g.arc(x, y, px * 3.5, 0, tau)
    g.fillStyle = ink
    g.fill()
  }
  g.save()
  g.globalCompositeOperation = 'destination-over'
  if (o.axes)
    ['#ff8398', '#50d9ac', '#8daaff'].forEach((ink, i) => {
      const at = (v: number): V => [i === 0 ? v : 0, i === 1 ? v : 0, i === 2 ? v : 0]
      const n = i === 2 ? 5 : 7
      for (let j = -n; j <= n; j++)
        if (j) {
          const { x, y } = project(at(j))
          g.fillStyle = ink
          g.font = `${px * 11}px monospace`
          g.fillRect(x - px, y - px, 2 * px, 2 * px)
          if (j % 2 === 0 && k > 25 * px) g.fillText(String(j), x + 6 * px, y + 13 * px)
        }
      const { x, y } = project(at(n + 0.45))
      g.font = `italic bold ${px * 17}px serif`
      g.fillText('xyz'[i], x - 4 * px, y + 4 * px)
      line([at(-n), at(n)], ink + 'aa', 1.3)
    })
  if (o.grid)
    for (let i = -9; i <= 9; i++) {
      line(
        [
          [-9, i, 0],
          [9, i, 0],
        ],
        '#90a3c336',
      )
      line(
        [
          [i, -9, 0],
          [i, 9, 0],
        ],
        '#90a3c336',
      )
    }
  g.restore()
  const gold = '#ffc67d',
    body = o.body
  if (body && o.cut) {
    const { z, box, w, d, outer, inner } = body
    const rect = (a: number, b: number): V[] => [
      [-a, -b, z],
      [a, -b, z],
      [a, b, z],
      [-a, b, z],
    ]
    g.setLineDash([px * 5, px * 5])
    line(rect(5, 5), gold + '94', 1, gold + '10')
    g.setLineDash([])
    const circle = (r: number) => list(128, (u) => polar(u, r, z))
    if (box) line(rect(w / 2, d / 2), gold, 2, gold + '60')
    else if (!outer) dot([0, 0, z], gold)
    else line([...circle(outer), ...(inner ? circle(inner) : [])], gold, 2, gold + '60', 129)
  }
  if (o.plane) {
    const { x, y, z, dx, dy } = o.plane
    const at = (u: number, v: number): V => [x + u, y + v, z + dx * u + dy * v]
    line([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], gold, 1.5, gold + '55')
    dot([x, y, z], gold)
  }
  if (!o.model) {
    const points = tesseract((o.angle * PI) / 180)
    g.globalAlpha = o.alpha
    points.forEach((p, i) => {
      for (const bit of [1, 2, 4, 8])
        if (!(i & bit)) line([p, points[i | bit]], bit === 8 ? '#90acff' : i & 8 ? o.color : '#af82ff', 2)
    })
    points.forEach((p) => dot(p, '#d9fcff'))
    g.globalAlpha = 1
  }
}
