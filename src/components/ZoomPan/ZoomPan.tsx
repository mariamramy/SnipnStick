import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import './ZoomPan.css'

// ── Pinch zoom + pan ─────────────────────────────────────────────────────
// Wraps any content (sticker image, brush canvas, object photo, print sheet)
// in a box you can zoom into:
//   - two fingers: pinch to zoom, move to pan
//   - one finger on empty space (when zoomed in): pan
//   - double-tap / double-click: zoom in there, double-tap again to fit
//   - two-finger tap (both fingers down and up quickly, without moving): onTwoFingerTap (undo)
//   - trackpad pinch / Ctrl + mouse wheel: zoom around the pointer
//   - the +, −, and Fit buttons
//
// The zoomable window can be bigger than the content (areaWidth/areaHeight):
// then the content sits centered in it, and zooming in uses the whole window.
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
    onTwoFingerTap?: () => void
    doubleTapZoom?: boolean       // off while painting or cropping, where taps mean something else
    areaWidth?: number            // size of the zoom window (defaults to the content size)
    areaHeight?: number
    className?: string
}

export default function ZoomPan({ children, width, height, scaleRef, onGestureStart, onTwoFingerTap, doubleTapZoom = false, areaWidth, areaHeight, className }: ZoomPanProps) {
    const aw = Math.max(width, areaWidth ?? width), ah = Math.max(height, areaHeight ?? height)
    const fitView = (): View => ({ scale: 1, x: (aw - width) / 2, y: (ah - height) / 2 })
    const lastTap = useRef<{ t: number, x: number, y: number } | null>(null)
    const tapStart = useRef<{ t: number, x: number, y: number } | null>(null)
    const twoTap = useRef<{ t: number, moved: boolean } | null>(null)
    const outerRef = useRef<HTMLDivElement>(null)
    const innerRef = useRef<HTMLDivElement>(null)
    const view = useRef<View>({ scale: 1, x: 0, y: 0 })
    const pointers = useRef(new Map<number, { x: number, y: number }>())
    const pinch = useRef<{ dist: number, midX: number, midY: number, start: View } | null>(null)
    const pan = useRef<{ x: number, y: number, start: View, id: number } | null>(null)
    const [label, setLabel] = useState(100)
    const [atFit, setAtFit] = useState(true)

    const clamp = (v: View): View => {
        const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale))
        // Keep at least half the box covered by content, so it can't be lost off-screen.
        const cw = width * scale, ch = height * scale
        const minX = Math.min(0, aw - cw) - aw / 2, maxX = Math.max(0, aw - cw) + aw / 2
        const minY = Math.min(0, ah - ch) - ah / 2, maxY = Math.max(0, ah - ch) + ah / 2
        return { scale, x: Math.min(maxX, Math.max(minX, v.x)), y: Math.min(maxY, Math.max(minY, v.y)) }
    }

    const apply = (v: View, commit = false) => {
        view.current = clamp(v)
        if (scaleRef) scaleRef.current = view.current.scale
        const el = innerRef.current
        if (el) el.style.transform = `translate(${view.current.x}px, ${view.current.y}px) scale(${view.current.scale})`
        if (commit) {
            setLabel(Math.round(view.current.scale * 100))
            const f = fitView()
            setAtFit(Math.abs(view.current.scale - 1) < 0.01 && Math.abs(view.current.x - f.x) < 1 && Math.abs(view.current.y - f.y) < 1)
        }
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
    useEffect(() => { apply(fitView(), true) }, [width, height, aw, ah]) // eslint-disable-line react-hooks/exhaustive-deps

    const atFitNow = () => { const f = fitView(); return view.current.scale === 1 && view.current.x === f.x && view.current.y === f.y }

    // Ctrl + wheel (and trackpad pinch, which browsers report as Ctrl + wheel).
    // Added by hand because React's wheel listener is passive and can't preventDefault.
    useEffect(() => {
        const el = outerRef.current
        if (!el) return
        const onWheel = (e: WheelEvent) => {
            if (!e.ctrlKey && atFitNow()) return // let the page scroll normally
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
            twoTap.current = { t: e.timeStamp, moved: false }
            try { outerRef.current?.setPointerCapture(e.pointerId) } catch { /* ignore */ }
            startPinch()
        } else if (pointers.current.size > 2) {
            e.stopPropagation()
        }
    }

    // Bubble phase: only reached if no child handled the press (empty space).
    const onPointerDown = (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        tapStart.current = { t: e.timeStamp, x: e.clientX, y: e.clientY }
        if (pinch.current || atFitNow()) return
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
            if (Math.abs(dist - p.dist) > 12 || Math.hypot(mid.x - p.midX, mid.y - p.midY) > 12) {
                if (twoTap.current) twoTap.current.moved = true
            }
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
                const startView = pinch.current!.start
                pinch.current = null
                const t = twoTap.current
                twoTap.current = null
                // Quick and still: it was a two-finger tap, not a pinch. Put the view back and undo.
                if (t && !t.moved && e.timeStamp - t.t < 300 && onTwoFingerTap) {
                    apply(startView, true)
                    onTwoFingerTap()
                } else {
                    apply(view.current, true)
                }
            }
        } else if (doubleTapZoom && tapStart.current && pointers.current.size === 0) {
            handleTapEnd(e)
        }
        if (pan.current?.id === e.pointerId) {
            pan.current = null
            apply(view.current, true)
        }
    }

    // Double-tap: zoom 2.5× around the tapped spot; double-tap again goes back to fit.
    const handleTapEnd = (e: React.PointerEvent) => {
        const s = tapStart.current
        tapStart.current = null
        if (!s || e.timeStamp - s.t > 250 || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) { lastTap.current = null; return }
        const now = e.timeStamp
        const prev = lastTap.current
        if (prev && now - prev.t < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 40) {
            lastTap.current = null
            pan.current = null
            if (atFitNow()) {
                const p = local(e.clientX, e.clientY)
                apply(zoomAt(2.5, p.x, p.y), true)
            } else {
                apply(fitView(), true)
            }
        } else {
            lastTap.current = { t: now, x: e.clientX, y: e.clientY }
        }
    }

    const zoomButton = (factor: number) => apply(zoomAt(factor, aw / 2, ah / 2), true)

    return (
        <div className={`zoom-pan ${className ?? ''}`} style={{ width: aw, height: ah }}>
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
                <span className="zoom-label" aria-live="polite">{label}%</span>
                <button onClick={() => zoomButton(1.5)} aria-label="Zoom in">+</button>
                {!atFit && <button className="zoom-fit" onClick={() => apply(fitView(), true)}>Fit</button>}
            </div>
        </div>
    )
}
