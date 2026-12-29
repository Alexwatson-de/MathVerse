import { memo, useLayoutEffect, useState, useRef, useEffect } from 'react'
import type { LucideIcon } from 'lucide-react'
import { X } from 'lucide-react'
import katex from 'katex'
import { clamp } from '../engine/plot'
export function Icon({
  icon: I,
  label,
  onClick,
  active,
  disabled,
  size = 17,
  className = '',
}: {
  icon: LucideIcon
  label: string
  onClick?: React.MouseEventHandler<HTMLButtonElement>
  active?: boolean
  disabled?: boolean
  size?: number
  className?: string
}) {
  return (
    <button
      type="button"
      className={'icon ' + (active ? 'active ' : '') + className}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <I size={size} />
    </button>
  )
}
export const TeX = memo(function TeX({ tex }: { tex: string }) {
  return (
    <span
      className="formula"
      dangerouslySetInnerHTML={{
        __html: katex.renderToString(tex, {
          throwOnError: false,
          strict: 'ignore',
          maxExpand: 500,
          maxSize: 8,
          output: 'htmlAndMathml',
        }),
      }}
    />
  )
})
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      onCancel={close}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <Icon icon={X} label="Close" onClick={close} />
        </header>
        <div className="modalContent">{children}</div>
      </div>
    </dialog>
  )
}
export function Num({
  label,
  value,
  set,
  min = -1e8,
  max = 1e8,
  step = 'any',
}: {
  label: string
  value: number
  set: (v: number) => void
  min?: number
  max?: number
  step?: number | string
}) {
  const [s, S] = useState(String(value)),
    ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (document.activeElement !== ref.current) S(String(value))
  }, [value])
  return (
    <input
      className="num"
      type="number"
      ref={ref}
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={s}
      onChange={(e) => {
        S(e.target.value)
        const n = e.target.valueAsNumber
        if (n >= min && n <= max) set(n)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      onBlur={() => S(String(value))}
    />
  )
}
export function Slider({
  value,
  set,
  min,
  max,
  step,
  label,
}: {
  label: string
  value: number
  set: (v: number) => void
  min: number
  max: number
  step: number
}) {
  return (
    <input
      className="slider"
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => set(+e.target.value)}
      style={
        { '--progress': `${clamp(((value - min) / (max - min)) * 100, 0, 100)}%` } as React.CSSProperties
      }
    />
  )
}
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null),
    [size, S] = useState({ w: 800, h: 500 })
  useLayoutEffect(() => {
    const el = ref.current!
    const observer = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width && r.height) S({ w: r.width, h: r.height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, ...size }
}
export function Resize({ change, vertical = false }: { change: (n: number) => void; vertical?: boolean }) {
  return (
    <div
      className={'resize ' + (vertical ? 'horizontal' : '')}
      role="separator"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) change(vertical ? e.movementY : e.movementX)
      }}
    />
  )
}
