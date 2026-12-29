import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import type { Quality } from './materials'

export type Vec3 = [number, number, number]
export type View = { position: Vec3; target: Vec3; fov?: number }
export type Environment = {
  /** Height of the shadow-catching floor in scene units, or null for none. */
  ground?: number | null
  /** Approximate scene radius used for shadows, floor and fog. */
  radius?: number
}
export type Inspection = { name: string; lines: string[] }
export type Draggable = {
  /** World-space plane on which the pointer is projected while dragging. */
  plane: THREE.Plane
  move: (world: THREE.Vector3) => void
  end?: () => void
}
type Tween = { from: View; to: View; start: number; duration: number }
/** Optional Host settings. The defaults keep the interactive viewport behaviour. */
export type HostOptions = {
  /** Fixed device pixel ratio (e.g. 1 for video frames of an exact size). Default: devicePixelRatio, capped by quality. */
  pixelRatio?: number
  /** false: no orbit controls, picking, render loop or CSS label layer – frames are drawn with renderNow(). Default true. */
  interactive?: boolean
  /** Keep the WebGL drawing buffer after compositing (to read pixels outside the render call). Default false. */
  preserveDrawingBuffer?: boolean
}

const tmp = new THREE.Vector3()
const tmpSize = new THREE.Vector2()
const smooth = (x: number) => x * x * (3 - 2 * x)

/**
 * One WebGL renderer, camera, light rig and label layer per viewport.
 * Rendering is on demand: the loop only draws after changes, camera motion or tweens.
 */
export class Host {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.05, 600)
  readonly controls: OrbitControls
  readonly labels = new CSS2DRenderer()
  readonly world = new THREE.Group()
  readonly lines = new Set<LineMaterial>()
  onInspect?: (i: Inspection | null) => void
  onUserCamera?: () => void
  frames = 0
  private key = new THREE.DirectionalLight('#fff6ea', 2.6)
  private rim = new THREE.DirectionalLight('#9fb6ff', 0.7)
  private hemi = new THREE.HemisphereLight('#dbe6ff', '#1d2129', 0.55)
  private ground: THREE.Mesh
  private floor: THREE.GridHelper
  private selection = new THREE.BoxHelper(new THREE.Object3D(), '#ffffff')
  private env: THREE.Texture
  private dirty = true
  private raf = 0
  private tween?: Tween
  private observer: ResizeObserver
  private drag?: { target: Draggable; id: number }
  private down?: { x: number; y: number }
  private ray = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private quality: Quality
  private radius = 8
  private readonly interactive: boolean

  constructor(private el: HTMLElement, quality: Quality, private options: HostOptions = {}) {
    this.quality = quality
    this.interactive = options.interactive !== false
    const renderer = (this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: !!options.preserveDrawingBuffer,
    }))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.domElement.className = 'mv3dCanvas'
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D concept viewport')
    renderer.domElement.setAttribute('role', 'img')
    el.append(renderer.domElement)
    this.labels.domElement.className = 'mv3dLabels'
    if (this.interactive) el.append(this.labels.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this.scene.environment = this.env
    this.scene.environmentIntensity = 0.55
    this.scene.background = new THREE.Color('#0d1015')
    this.scene.fog = new THREE.Fog('#0d1015', 30, 90)

    this.key.position.set(6, 12, 8)
    this.key.castShadow = true
    this.key.shadow.mapSize.set(2048, 2048)
    this.key.shadow.bias = -0.0004
    this.key.shadow.normalBias = 0.02
    this.key.shadow.radius = 3
    this.rim.position.set(-8, 5, -9)
    this.scene.add(this.key, this.key.target, this.rim, this.hemi, this.world)

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.32 }))
    this.ground.rotation.x = -Math.PI / 2
    this.ground.receiveShadow = true
    this.floor = new THREE.GridHelper(1, 20, '#2b3340', '#1a2029')
    ;(this.floor.material as THREE.Material).transparent = true
    ;(this.floor.material as THREE.Material).opacity = 0.75
    this.selection.visible = false
    this.scene.add(this.ground, this.floor, this.selection)

    this.camera.position.set(6, 5, 9)
    const controls = (this.controls = new OrbitControls(this.camera, renderer.domElement))
    controls.enableDamping = true
    controls.dampingFactor = 0.09
    controls.screenSpacePanning = true
    controls.maxDistance = 120
    controls.addEventListener('start', () => {
      this.tween = undefined
      this.onUserCamera?.()
    })
    controls.addEventListener('change', () => (this.dirty = true))
    controls.enabled = this.interactive

    const c = renderer.domElement
    if (this.interactive) {
      c.addEventListener('pointerdown', this.pointerDown)
      c.addEventListener('pointermove', this.pointerMove)
      c.addEventListener('pointerup', this.pointerUp)
      c.addEventListener('pointercancel', this.pointerUp)
    }

    this.setQuality(quality)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(el)
    this.resize()
    if (this.interactive) this.raf = requestAnimationFrame(this.tick)
  }

  setQuality(q: Quality) {
    this.quality = q
    this.renderer.setPixelRatio(this.options.pixelRatio ?? Math.min(globalThis.devicePixelRatio || 1, q === 'high' ? 2 : 1))
    this.renderer.shadowMap.enabled = q === 'high'
    this.key.castShadow = q === 'high'
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
      if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true
    })
    this.resize()
  }

  setEnvironment(env: Environment = {}) {
    const r = (this.radius = env.radius ?? 8)
    const y = env.ground
    this.ground.visible = this.floor.visible = y !== null
    this.ground.position.y = (y ?? 0) - 0.002
    this.ground.scale.set(r * 6, r * 6, 1)
    this.floor.position.y = (y ?? 0) - 0.004
    this.floor.scale.setScalar(r * 4)
    const cam = this.key.shadow.camera
    cam.left = cam.bottom = -r * 1.4
    cam.right = cam.top = r * 1.4
    cam.near = 0.5
    cam.far = r * 8
    cam.updateProjectionMatrix()
    this.key.position.set(r * 0.7, r * 1.6, r * 1.0)
    const fog = this.scene.fog as THREE.Fog
    fog.near = r * 3.5
    fog.far = r * 11
    this.controls.maxDistance = r * 8
    this.dirty = true
  }

  /** Move the camera to a view, optionally with a smooth transition. */
  setView(view: View, animate = true, duration = 0.9) {
    const from: View = {
      position: this.camera.position.toArray() as Vec3,
      target: this.controls.target.toArray() as Vec3,
      fov: this.camera.fov,
    }
    if (!animate) {
      this.apply(view, view, 1)
      this.tween = undefined
    } else this.tween = { from, to: view, start: performance.now(), duration: duration * 1000 }
    this.dirty = true
  }
  private apply(a: View, b: View, k: number) {
    this.camera.position.fromArray(a.position).lerp(tmp.fromArray(b.position), k)
    this.controls.target.fromArray(a.target).lerp(tmp.fromArray(b.target), k)
    this.camera.fov = THREE.MathUtils.lerp(a.fov ?? 40, b.fov ?? 40, k)
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.controls.target)
  }

  invalidate() {
    this.dirty = true
  }

  /** Render now and return a PNG data URL (reads before the buffer is cleared). */
  snapshot() {
    this.render()
    return this.renderer.domElement.toDataURL('image/png')
  }

  stats() {
    const info = this.renderer.info
    let objects = 0
    this.world.traverse(() => objects++)
    return { geometries: info.memory.geometries, textures: info.memory.textures, calls: info.render.calls, triangles: info.render.triangles, objects, frames: this.frames, quality: this.quality }
  }

  select(object: THREE.Object3D | null) {
    this.selection.visible = !!object
    if (object) this.selection.setFromObject(object)
    this.dirty = true
  }

  private render() {
    this.frames++
    if (this.selection.visible) this.selection.update()
    this.renderer.render(this.scene, this.camera)
    if (this.interactive) this.labels.render(this.scene, this.camera)
  }

  /** Draw one frame synchronously (resizing first if the container changed). Used by the offline video renderer. */
  renderNow() {
    const w = Math.max(1, this.el.clientWidth),
      h = Math.max(1, this.el.clientHeight)
    const size = this.renderer.getSize(tmpSize)
    if (size.x !== w || size.y !== h) this.resize()
    this.dirty = false
    this.render()
  }

  /** Stop the on-demand render loop (renderNow() still works). */
  stopLoop() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick)
    if (this.tween) {
      const { from, to, start, duration } = this.tween
      const k = Math.min(1, (now - start) / duration)
      this.apply(from, to, smooth(k))
      if (k >= 1) this.tween = undefined
      this.dirty = true
    }
    if (this.controls.update()) this.dirty = true
    if (this.dirty) {
      this.dirty = false
      this.render()
    }
  }

  private resize() {
    const w = Math.max(1, this.el.clientWidth),
      h = Math.max(1, this.el.clientHeight)
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = this.renderer.domElement.style.height = '100%'
    this.labels.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    const ratio = this.renderer.getPixelRatio()
    for (const m of this.lines) m.resolution.set(w * ratio, h * ratio)
    this.dirty = true
  }

  private cast(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    this.ray.setFromCamera(this.pointer, this.camera)
    return this.ray
  }
  private hit(e: PointerEvent, key: 'drag' | 'inspect') {
    const hits = this.cast(e).intersectObject(this.world, true)
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object
      while (o && !o.userData[key]) o = o.parent
      if (o && o.visible) return o
    }
    return null
  }
  private pointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    this.down = { x: e.clientX, y: e.clientY }
    const o = this.hit(e, 'drag')
    if (!o) return
    this.drag = { target: o.userData.drag as Draggable, id: e.pointerId }
    this.controls.enabled = false
    this.renderer.domElement.setPointerCapture(e.pointerId)
    this.renderer.domElement.style.cursor = 'grabbing'
    e.stopPropagation()
  }
  private pointerMove = (e: PointerEvent) => {
    if (this.drag) {
      const p = this.cast(e).ray.intersectPlane(this.drag.target.plane, new THREE.Vector3())
      if (p) this.drag.target.move(p)
      this.dirty = true
      return
    }
    if (e.buttons) return
    this.renderer.domElement.style.cursor = this.hit(e, 'drag') ? 'grab' : this.hit(e, 'inspect') ? 'pointer' : ''
  }
  private pointerUp = (e: PointerEvent) => {
    const moved = this.down ? Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) : 99
    if (this.drag) {
      this.drag.target.end?.()
      this.drag = undefined
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = ''
    }
    if (moved < 4 && e.type === 'pointerup') {
      const o = this.hit(e, 'inspect')
      this.select(o)
      const info = o?.userData.inspect as (() => Inspection) | undefined
      this.onInspect?.(info ? info() : null)
    }
    this.down = undefined
  }

  dispose() {
    this.stopLoop()
    this.observer.disconnect()
    this.controls.dispose()
    const c = this.renderer.domElement
    c.removeEventListener('pointerdown', this.pointerDown)
    c.removeEventListener('pointermove', this.pointerMove)
    c.removeEventListener('pointerup', this.pointerUp)
    c.removeEventListener('pointercancel', this.pointerUp)
    this.ground.geometry.dispose()
    ;(this.ground.material as THREE.Material).dispose()
    this.floor.geometry.dispose()
    ;(this.floor.material as THREE.Material).dispose()
    this.selection.geometry.dispose()
    ;(this.selection.material as THREE.Material).dispose()
    this.env.dispose()
    this.key.shadow.map?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    c.remove()
    this.labels.domElement.remove()
  }
}
