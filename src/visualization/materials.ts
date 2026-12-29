import * as THREE from 'three'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'

export type Quality = 'high' | 'low'
export const palette = {
  teal: '#4ce7c2',
  violet: '#ab91ff',
  amber: '#ffb369',
  blue: '#63b4ff',
  rose: '#ff779e',
  lime: '#dae876',
  white: '#eef1f6',
  steel: '#9aa4b4',
  ink: '#151a21',
  red: '#ff6b6b',
}

/**
 * Draw anti-aliased parameter lines on a lit surface. The geometry must have a
 * `gridCoord` vec2 attribute (Kit.surface adds it), e.g. the math (x, y) of each
 * vertex, so lines stay attached to the surface while it deforms.
 */
export function gridify(
  material: THREE.MeshStandardMaterial,
  opts: { scale?: number; color?: THREE.ColorRepresentation; strength?: number } = {},
) {
  const uniforms = {
    gridScale: { value: opts.scale ?? 1 },
    gridColor: { value: new THREE.Color(opts.color ?? '#0b1016') },
    gridStrength: { value: opts.strength ?? 0.55 },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader =
      'attribute vec2 gridCoord;\nvarying vec2 vGrid;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGrid = gridCoord;')
    shader.fragmentShader =
      'uniform float gridScale;\nuniform vec3 gridColor;\nuniform float gridStrength;\nvarying vec2 vGrid;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  vec2 gc = vGrid * gridScale;
  vec2 gw = max(fwidth(gc), vec2(1e-4));
  vec2 gl = abs(fract(gc - 0.5) - 0.5) / gw;
  float gline = 1.0 - min(min(gl.x, gl.y), 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, gridColor, gline * gridStrength);`,
      )
  }
  material.customProgramCacheKey = () => 'mv-grid'
  material.userData.grid = uniforms
  return material
}

/** Shared, disposable material library. Cached materials must not be faded per object. */
export class Materials {
  private cache = new Map<string, THREE.Material>()
  private owned = new Set<THREE.Material>()
  readonly lines = new Set<LineMaterial>()
  constructor(private quality: () => Quality) {}

  private shared<T extends THREE.Material>(key: string, make: () => T): T {
    let m = this.cache.get(key) as T | undefined
    if (!m) {
      m = make()
      this.cache.set(key, m)
    }
    return m
  }
  /** Track a material that is owned by one object (safe to fade or recolour). */
  own<T extends THREE.Material>(m: T): T {
    this.owned.add(m)
    if (m instanceof LineMaterial) this.lines.add(m)
    return m
  }
  metal(color: THREE.ColorRepresentation = palette.steel, roughness = 0.28) {
    return this.shared(`metal${color}${roughness}`, () => new THREE.MeshStandardMaterial({ color, metalness: 0.92, roughness }))
  }
  plastic(color: THREE.ColorRepresentation, roughness = 0.34) {
    return this.shared(
      `plastic${color}${roughness}`,
      () => new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.25 }),
    )
  }
  matte(color: THREE.ColorRepresentation, roughness = 0.88) {
    return this.shared(`matte${color}${roughness}`, () => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 }))
  }
  glass(color: THREE.ColorRepresentation, opacity = 0.26) {
    return this.shared(
      `glass${color}${opacity}`,
      () =>
        new THREE.MeshPhysicalMaterial({
          color,
          transparent: true,
          opacity,
          roughness: 0.08,
          metalness: 0,
          clearcoat: 1,
          clearcoatRoughness: 0.06,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
    )
  }
  /** Unlit colour for highlights, markers and thin helper lines. */
  glow(color: THREE.ColorRepresentation, opacity = 1) {
    return this.shared(
      `glow${color}${opacity}`,
      () => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false, depthWrite: opacity >= 1 }),
    )
  }
  /** A fresh lit material per call (safe to fade). */
  fresh(color: THREE.ColorRepresentation, opts: THREE.MeshPhysicalMaterialParameters = {}) {
    return this.own(new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.3, ...opts }))
  }
  /** Vertex-coloured surface with optional parameter grid. */
  surface(opts: { opacity?: number; grid?: number; gridColor?: THREE.ColorRepresentation; metalness?: number } = {}) {
    const m = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.48,
      metalness: opts.metalness ?? 0.05,
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
      depthWrite: (opts.opacity ?? 1) >= 1,
    })
    if (opts.grid !== 0) gridify(m, { scale: opts.grid ?? 1, color: opts.gridColor })
    return this.own(m)
  }
  line(color: THREE.ColorRepresentation, width = 2.5, opts: { dashed?: boolean; opacity?: number } = {}) {
    const m = new LineMaterial({
      color: new THREE.Color(color).getHex(),
      linewidth: width,
      dashed: !!opts.dashed,
      dashSize: 0.18,
      gapSize: 0.12,
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
      worldUnits: false,
    })
    m.toneMapped = false
    return this.own(m)
  }
  get high() {
    return this.quality() === 'high'
  }
  dispose() {
    for (const m of this.cache.values()) m.dispose()
    for (const m of this.owned) m.dispose()
    this.cache.clear()
    this.owned.clear()
    this.lines.clear()
  }
}
