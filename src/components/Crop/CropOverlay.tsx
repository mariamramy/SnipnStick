import { useEffect, useRef, useState } from 'react'
import { type CropRegion } from '../../types'
import './Crop.css'

// ── Crop overlay ─────────────────────────────────────────────────────────
// An SVG laid exactly over the sticker image. Its viewBox is the image's own
// pixel size, so every coordinate here is an image pixel, at any zoom level.
//
// Box shapes (rectangle, square, circle, oval):
//   - drag inside the box to move it
//   - drag a handle to resize. Rectangle and oval have 8 handles, so each side
//     moves on its own (width and height change separately). Square and circle
//     keep equal sides, so they only get the 4 corner handles.
//   - drag outside the box to draw a new one
// Freestyle: draw around what you want to keep; lifting the finger closes the loop.

export type CropTool = 'free' | 'rect' | 'square' | 'circle' | 'oval'

interface Box { x: number, y: number, w: number, h: number }
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

const CORNERS: Handle[] = ['nw', 'ne', 'se', 'sw']
const ALL_HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

interface CropOverlayProps {
    tool: CropTool
    imageWidth: number
    imageHeight: number
    onChange: (region: CropRegion | null) => void
}

function initialBox(tool: CropTool, W: number, H: number): Box {
    if (tool === 'square' || tool === 'circle') {
        const s = Math.min(W, H) * 0.7
        return { x: (W - s) / 2, y: (H - s) / 2, w: s, h: s }
    }
    return { x: W * 0.15, y: H * 0.15, w: W * 0.7, h: H * 0.7 }
}

function handlePoint(b: Box, h: Handle): [number, number] {
    const x = h.includes('w') ? b.x : h.includes('e') ? b.x + b.w : b.x + b.w / 2
    const y = h.includes('n') ? b.y : h.includes('s') ? b.y + b.h : b.y + b.h / 2
    return [x, y]
}

export default function CropOverlay({ tool, imageWidth: W, imageHeight: H, onChange }: CropOverlayProps) {
    const svgRef = useRef<SVGSVGElement>(null)
    const locked = tool === 'square' || tool === 'circle'
    const [box, setBox] = useState<Box | null>(() => (tool === 'free' ? null : initialBox(tool, W, H)))
    const [path, setPath] = useState<[number, number][]>([])
    const [pxPerScreenPx, setPxPerScreenPx] = useState(1)
    const action = useRef<
        | { kind: 'move', startX: number, startY: number, start: Box }
        | { kind: 'resize', handle: Handle, start: Box }
        | { kind: 'draw', startX: number, startY: number, previous: Box | null }
        | { kind: 'free' }
        | null
    >(null)

    // Report the region to the parent whenever it changes.
    useEffect(() => {
        if (tool === 'free') {
            if (path.length < 3) return onChange(null)
            const xs = path.map((p) => p[0]), ys = path.map((p) => p[1])
            const x = Math.max(0, Math.floor(Math.min(...xs))), y = Math.max(0, Math.floor(Math.min(...ys)))
            const w = Math.min(W, Math.ceil(Math.max(...xs))) - x, h = Math.min(H, Math.ceil(Math.max(...ys))) - y
            if (w < 2 || h < 2) return onChange(null)
            onChange({ x, y, w, h, shape: { kind: 'path', points: path.map(([px, py]) => [(px - x) / w, (py - y) / h]) } })
        } else if (box && box.w >= 2 && box.h >= 2) {
            const x = Math.round(box.x), y = Math.round(box.y)
            onChange({ x, y, w: Math.round(box.w), h: Math.round(box.h), shape: { kind: tool === 'circle' || tool === 'oval' ? 'ellipse' : 'rect' } })
        } else {
            onChange(null)
        }
    }, [box, path, tool]) // eslint-disable-line react-hooks/exhaustive-deps

    // Screen pixel → image pixel. getBoundingClientRect includes any zoom.
    const toImage = (e: React.PointerEvent) => {
        const r = svgRef.current!.getBoundingClientRect()
        return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H, ratio: W / r.width }
    }

    const clampBox = (b: Box): Box => {
        let { x, y, w, h } = b
        w = Math.min(w, W); h = Math.min(h, H)
        if (locked) { const s = Math.min(w, h); w = s; h = s }
        x = Math.min(Math.max(0, x), W - w)
        y = Math.min(Math.max(0, y), H - h)
        return { x, y, w, h }
    }

    const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
        e.stopPropagation()
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
        const p = toImage(e)
        setPxPerScreenPx(p.ratio)
        if (tool === 'free') {
            action.current = { kind: 'free' }
            setPath([[p.x, p.y]])
            return
        }
        const target = (e.target as Element).getAttribute('data-handle') as Handle | null
        if (box && target) {
            action.current = { kind: 'resize', handle: target, start: box }
        } else if (box && p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h) {
            action.current = { kind: 'move', startX: p.x, startY: p.y, start: box }
        } else {
            action.current = { kind: 'draw', startX: p.x, startY: p.y, previous: box }
            setBox({ x: p.x, y: p.y, w: 0, h: 0 })
        }
    }

    const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
        const a = action.current
        if (!a) return
        e.stopPropagation()
        const p = toImage(e)
        const px = Math.min(W, Math.max(0, p.x)), py = Math.min(H, Math.max(0, p.y))

        if (a.kind === 'free') {
            setPath((prev) => {
                const last = prev[prev.length - 1]
                // Skip points closer than ~2 screen px: fewer points, same shape.
                return last && Math.hypot(px - last[0], py - last[1]) < 2 * p.ratio ? prev : [...prev, [px, py]]
            })
        } else if (a.kind === 'move') {
            setBox(clampBox({ ...a.start, x: a.start.x + px - a.startX, y: a.start.y + py - a.startY }))
        } else if (a.kind === 'draw') {
            let w = px - a.startX, h = py - a.startY
            if (locked) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s }
            setBox(clampBox({ x: Math.min(a.startX, a.startX + w), y: Math.min(a.startY, a.startY + h), w: Math.abs(w), h: Math.abs(h) }))
        } else if (a.kind === 'resize') {
            const s = a.start
            let left = s.x, top = s.y, right = s.x + s.w, bottom = s.y + s.h
            if (a.handle.includes('w')) left = Math.min(px, right - 4)
            if (a.handle.includes('e')) right = Math.max(px, left + 4)
            if (a.handle.includes('n')) top = Math.min(py, bottom - 4)
            if (a.handle.includes('s')) bottom = Math.max(py, top + 4)
            if (locked) {
                // Equal sides, anchored at the opposite corner.
                const side = Math.max(right - left, bottom - top)
                if (a.handle.includes('w')) left = right - side; else right = left + side
                if (a.handle.includes('n')) top = bottom - side; else bottom = top + side
            }
            setBox(clampBox({ x: left, y: top, w: right - left, h: bottom - top }))
        }
    }

    const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
        const a = action.current
        if (a) e.stopPropagation()
        // A tap or tiny drag outside the box is a slip, not a new box: keep the old one.
        if (a?.kind === 'draw' && a.previous && box && Math.min(box.w, box.h) < 12 * pxPerScreenPx) setBox(a.previous)
        action.current = null
    }

    // Shape outline as an SVG path, also used to dim everything outside it.
    let shapePath = ''
    if (tool === 'free' && path.length > 1) {
        shapePath = 'M' + path.map(([x, y]) => `${x} ${y}`).join(' L') + ' Z'
    } else if (box && tool !== 'free') {
        if (tool === 'circle' || tool === 'oval') {
            const rx = box.w / 2, ry = box.h / 2, cx = box.x + rx, cy = box.y + ry
            shapePath = `M${cx - rx} ${cy} A${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`
        } else {
            shapePath = `M${box.x} ${box.y} H${box.x + box.w} V${box.y + box.h} H${box.x} Z`
        }
    }
    const stroke = 2 * pxPerScreenPx
    const handleR = 9 * pxPerScreenPx

    return (
        <svg
            ref={svgRef}
            className="crop-overlay"
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerEnter={(e) => setPxPerScreenPx(W / e.currentTarget.getBoundingClientRect().width)}
        >
            {shapePath && <path d={`M0 0 H${W} V${H} H0 Z ${shapePath}`} fillRule="evenodd" className="crop-dim" />}
            {shapePath && <path d={shapePath} className="crop-line" strokeWidth={stroke} />}
            {box && tool !== 'free' && (tool === 'circle' || tool === 'oval') && (
                <rect x={box.x} y={box.y} width={box.w} height={box.h} className="crop-guide" strokeWidth={stroke / 2} />
            )}
            {box && tool !== 'free' && (locked ? CORNERS : ALL_HANDLES).map((h) => {
                const [hx, hy] = handlePoint(box, h)
                return (
                    <g key={h}>
                        {/* Big invisible hit area: easy to grab with a finger. */}
                        <circle data-handle={h} cx={hx} cy={hy} r={handleR * 2.6} className="crop-handle-hit" />
                        <circle data-handle={h} cx={hx} cy={hy} r={handleR} className="crop-handle" strokeWidth={stroke} />
                    </g>
                )
            })}
        </svg>
    )
}
