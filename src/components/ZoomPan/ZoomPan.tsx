import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import './ZoomPan.css'

// ── Pinch zoom + pan ─────────────────────────────────────────────────────
// Wraps any content (sticker image, brush canvas, object photo, print sheet)
// in a box you can zoom into:
//   - two fingers: pinch to zoom, move to pan
//   - one finger on empty space (when zoomed in): pan
//   - trackpad pinch / Ctrl + mouse wheel: zoom around the pointer
//   - the +, −, and Fit buttons
//
// Same drag rule as the rest of the app: the live zoom/pan values live in a ref
// and go straight onto the element's CSS transform. React state only changes
// when a gesture ends (to update the % label), so pinching never re-renders.
//
// Children handle their own single-finger gestures (dragging a sticker, painting).
// When a second finger lands, this component takes over: it stops the event
// from reaching the children and calls onGestureStart so they can cancel
// whatever the first finger started.

const MIN_SCALE = 0.5
const MAX_SCALE = 8

interface View { scale: number, x: number, y: number }

interface ZoomPanProps {
    children: ReactNode
    width: number                 // size of the content at zoom 1 (the box keeps this size)
    height: number
    scaleRef?: RefObject<number>  // lets the parent read the current zoom (e.g. to convert drag distances)
    onGestureStart?: () => void
    className?: string
}

export default function ZoomPan({ children, width, height, scaleRef, onGestureStart, className }: ZoomPanProps) {
    const outerRef = useRef<HTMLDivElement>(null)
    const innerRef = useRef<HTMLDivElement>(null)
    const view = useRef<View>({ scale: 1, x: 0, y: 0 })
    const pointers = useRef(new Map<number, { x: number, y: number }>())
    const pinch = useRef<{ dist: number, midX: number, midY: number, start: View } | null>(null)
    const pan = useRef<{ x: number, y: number, start: View, id: number } | null>(null)
    const [label, setLabel] = useState(100)

    const clamp = (v: View): View => {
        const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale))
        // Keep at least half the box covered by content, so it can't be lost off-screen.
        const cw = width * scale, ch = height * scale
        const minX = Math.min(0, width - cw) - width / 2, maxX = Math.max(0, width - cw) + width / 2
        const minY = Math.min(0, height - ch) - height / 2, maxY = Math.max(0, height - ch) + height / 2
        return { scale, x: Math.min(maxX, Math.max(minX, v.x)), y: Math.min(maxY, Math.max(minY, v.y)) }
    }

    const apply = (v: View, commit = false) => {
        view.current = clamp(v)
        if (scaleRef) scaleRef.current = view.current.scale
        const el = innerRef.current
        if (el) el.style.transform = `translate(${view.current.x}px, ${view.current.y}px) scale(${view.current.scale})`
        if (commit) setLabel(Math.round(view.current.scale * 100))
    }

    // Zoom so that the point (px, py) inside the box stays under the finger/cursor.
    const zoomAt = (factor: number, px: number, py: number, from: View = view.current) => {
        const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, from.scale * factor))
        const k = scale / from.scale
        return { scale, x: px - (px - from.x) * k, y: py - (py - from.y) * k }
    }

    const local = (clientX: number, clientY: number) => {
        const r = outerRef.current!.getBoundingClientRect()
        return { x: clientX - r.left, y: clientY - r.top }
    }

    // Reset when the content size changes (new image, screen rotated).
    useEffect(() => { apply({ scale: 1, x: 0, y: 0 }, true) }, [width, height]) // eslint-disable-line react-hooks/exhaustive-deps

    // Ctrl + wheel (and trackpad pinch, which browsers report as Ctrl + wheel).
    // Added by hand because React's wheel listener is passive and can't preventDefault.
    useEffect(() => {
        const el = outerRef.current
        if (!el) return
        const onWheel = (e: WheelEvent) => {
            if (!e.ctrlKey && view.current.scale === 1) return // let the page scroll normally
            e.preventDefault()
            const p = local(e.clientX, e.clientY)
            if (e.ctrlKey) apply(zoomAt(Math.exp(-e.deltaY * 0.01), p.x, p.y), true)
            else apply({ ...view.current, x: view.current.x - e.deltaX, y: view.current.y - e.deltaY }, true)
        }
        el.addEventListener('wheel', onWheel, { passive: false })
        return () => el.removeEventListener('wheel', onWheel)
    })

    const startPinch = () => {
        const [a, b] = [...pointers.current.values()]
        const mid = local((a.x + b.x) / 2, (a.y + b.y) / 2)
        pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, midX: mid.x, midY: mid.y, start: { ...view.current } }
        pan.current = null
    }

    // Capture phase: runs BEFORE the children, so a second finger never reaches them.
    const onPointerDownCapture = (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse') return
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pointers.current.size === 2) {
            e.stopPropagation()
            onGestureStart?.()
            try { outerRef.current?.setPointerCapture(e.pointerId) } catch { /* ignore */ }
            startPinch()
        } else if (pointers.current.size > 2) {
            e.stopPropagation()
        }
    }

    // Bubble phase: only reached if no child handled the press (empty space).
    const onPointerDown = (e: React.PointerEvent) => {
        if (pinch.current || view.current.scale === 1) return
        if (e.pointerType === 'mouse' && e.button !== 0) return
        pan.current = { x: e.clientX, y: e.clientY, start: { ...view.current }, id: e.pointerId }
        try { outerRef.current?.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    }

    const onPointerMoveCapture = (e: React.PointerEvent) => {
        if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pinch.current && pointers.current.size >= 2) {
            e.stopPropagation()
            const [a, b] = [...pointers.current.values()]
            const dist = Math.hypot(a.x - b.x, a.y - b.y)
            const mid = local((a.x + b.x) / 2, (a.y + b.y) / 2)
            const p = pinch.current
            const zoomed = zoomAt(dist / p.dist, p.midX, p.midY, p.start)
            apply({ ...zoomed, x: zoomed.x + (mid.x - p.midX), y: zoomed.y + (mid.y - p.midY) })
        } else if (pan.current && pan.current.id === e.pointerId) {
            const s = pan.current.start
            apply({ ...s, x: s.x + e.clientX - pan.current.x, y: s.y + e.clientY - pan.current.y })
        }
    }

    const onPointerEndCapture = (e: React.PointerEvent) => {
        const wasPinching = !!pinch.current
        pointers.current.delete(e.pointerId)
        if (wasPinching) {
            e.stopPropagation()
            if (pointers.current.size < 2) {
                pinch.current = null
                apply(view.current, true)
            }
        }
        if (pan.current?.id === e.pointerId) {
            pan.current = null
            apply(view.current, true)
        }
    }

    const zoomButton = (factor: number) => apply(zoomAt(factor, width / 2, height / 2), true)

    return (
        <div className={`zoom-pan ${className ?? ''}`} style={{ width, height }}>
            <div
                ref={outerRef}
                className="zoom-pan-viewport"
                onPointerDownCapture={onPointerDownCapture}
                onPointerDown={onPointerDown}
                onPointerMoveCapture={onPointerMoveCapture}
                onPointerUpCapture={onPointerEndCapture}
                onPointerCancelCapture={onPointerEndCapture}
            >
                <div ref={innerRef} className="zoom-pan-content" style={{ width, height }}>
                    {children}
                </div>
            </div>
            <div className="zoom-controls" onPointerDown={(e) => e.stopPropagation()}>
                <button onClick={() => zoomButton(1 / 1.5)} aria-label="Zoom out">−</button>
                <button className="zoom-label" onClick={() => apply({ scale: 1, x: 0, y: 0 }, true)} title="Fit">{label}%</button>
                <button onClick={() => zoomButton(1.5)} aria-label="Zoom in">+</button>
            </div>
        </div>
    )
}
