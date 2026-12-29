import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Vector3 } from 'three'
import { Host, type Inspection, type View } from '../visualization/host'
import { Kit } from '../visualization/kit'
import type { Quality } from '../visualization/materials'
import type { Concept, Frame, SceneHandle, SceneOptions, Values } from '../concepts/types'

export type CameraRequest = { view: View; animate: boolean; id: number }
type Props = {
  concept: Concept
  values: Values
  frame: Frame
  options: SceneOptions & { annotations: boolean }
  camera: CameraRequest
  setParam: (key: string, value: number) => void
  onUserCamera: () => void
  overlay?: React.ReactNode
}

declare global {
  interface Window {
    __mv3d?: {
      stats: () => ReturnType<Host['stats']>
      snapshot: () => string
      concept: string
      frame: () => Frame
      rebuilds: number
      /** Client-pixel position of a named scene object (for automated interaction tests). */
      screen: (name: string) => { x: number; y: number } | null
    }
  }
}

/** Owns one Host for its lifetime and one Kit per concept build. */
export function Viewport({ concept, values, frame, options, camera, setParam, onUserCamera, overlay }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const host = useRef<Host | null>(null)
  const scene = useRef<{ kit: Kit; handle: SceneHandle; id: string; key: string } | null>(null)
  const [inspection, inspect] = useState<Inspection | null>(null)
  const [failed, fail] = useState('')
  const latest = useRef({ frame, values, options, setParam, onUserCamera })
  latest.current = { frame, values, options, setParam, onUserCamera }
  const rebuilds = useRef(0)

  useLayoutEffect(() => {
    let mine: Window['__mv3d']
    try {
      const h = (host.current = new Host(el.current!, options.quality))
      h.onInspect = inspect
      h.onUserCamera = () => latest.current.onUserCamera()
      window.__mv3d = mine = {
        stats: () => h.stats(),
        snapshot: () => h.snapshot(),
        concept: '',
        frame: () => latest.current.frame,
        rebuilds: 0,
        screen: (name) => {
          const o = h.world.getObjectByName(name)
          if (!o) return null
          const p = o.getWorldPosition(new Vector3()).project(h.camera)
          const r = h.renderer.domElement.getBoundingClientRect()
          return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height }
        },
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : 'WebGL is unavailable.')
    }
    return () => {
      scene.current?.handle.dispose?.()
      scene.current?.kit.dispose()
      scene.current = null
      host.current?.dispose()
      host.current = null
      if (window.__mv3d === mine) delete window.__mv3d
    }
  }, [])

  useEffect(() => {
    host.current?.setQuality(options.quality)
  }, [options.quality])

  // (Re)build geometry when the concept or a structural parameter changes.
  const key = concept.id + '|' + (concept.rebuild ?? []).map((k) => values[k]).join(',') + '|' + options.quality
  useLayoutEffect(() => {
    const h = host.current
    if (!h) return
    const previous = scene.current
    previous?.handle.dispose?.()
    previous?.kit.dispose()
    const kit = new Kit(h, () => latest.current.options.quality as Quality)
    kit.setParam = (k, v) => latest.current.setParam(k, v)
    let handle: SceneHandle
    try {
      handle = concept.scene(kit, values)
    } catch (e) {
      kit.dispose()
      fail(e instanceof Error ? e.message : String(e))
      return
    }
    scene.current = { kit, handle, id: concept.id, key }
    rebuilds.current++
    if (window.__mv3d) Object.assign(window.__mv3d, { concept: concept.id, rebuilds: rebuilds.current })
    if (previous?.id !== concept.id) {
      h.setEnvironment(concept.environment)
      h.select(null)
      inspect(null)
    }
    handle.update(latest.current.frame, latest.current.values, latest.current.options)
    h.invalidate()
  }, [key])

  useLayoutEffect(() => {
    const s = scene.current
    if (!s || s.id !== concept.id) return
    try {
      s.handle.update(frame, values, options)
    } catch (e) {
      console.error(e)
    }
    host.current?.invalidate()
  }, [frame, values, options.helpers, options.labels, options.annotations])

  useEffect(() => {
    host.current?.setView(camera.view, camera.animate)
  }, [camera.id])

  if (failed)
    return (
      <div className="mv3dFallback">
        <b>The 3D scene could not start.</b>
        <p>{failed}</p>
        <p>Use a browser with WebGL 2 enabled, or switch to Low quality in the controls.</p>
      </div>
    )
  return (
    <div ref={el} className={'mv3dViewport' + (options.labels ? '' : ' noLabels') + (options.annotations ? '' : ' noNotes')}>
      {overlay}
      {inspection && (
        <div className="mv3dInspect" role="dialog" aria-label="Selected object">
          <div className="row">
            <b>{inspection.name}</b>
            <div className="spacer" />
            <button
              className="icon"
              aria-label="Close inspector"
              onClick={() => {
                inspect(null)
                host.current?.select(null)
              }}
            >
              <X size={15} />
            </button>
          </div>
          {inspection.lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
      )}
    </div>
  )
}
