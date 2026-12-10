import { useRef } from 'react'

// Drag rule (same as the original object canvas): the position while the
// finger/mouse is moving lives in a ref and is applied straight to the
// element's CSS `translate`. React state (and IndexedDB) only change once,
// on release. No re-render per move, so dragging stays smooth on iPad.
//
// Pointer events cover mouse, touch and Apple Pencil with one set of handlers.
// setPointerCapture keeps the drag going even if the finger slides off the item.
//
// getZoom: the stage may be zoomed in (ZoomPan). A finger moving 100 screen px
// at 2× zoom moves the sticker only 50 px of stage, so distances are divided by it.

interface DragState {
    id: string
    el: HTMLElement
    startX: number
    startY: number
    originXCm: number
    originYCm: number
    moved: boolean
}

export function usePointerDrag(
    pxPerCm: number,
    onCommit: (id: string, xCm: number, yCm: number) => void,
    onSelect: (id: string) => void,
    getZoom: () => number = () => 1
) {
    const drag = useRef<DragState | null>(null)

    const onPointerDown = (e: React.PointerEvent<HTMLElement>, id: string, xCm: number, yCm: number) => {
        e.stopPropagation()
        e.preventDefault()
        onSelect(id)
        const el = e.currentTarget
        try { el.setPointerCapture(e.pointerId) } catch { /* pointer already gone; drag still works without capture */ }
        drag.current = { id, el, startX: e.clientX, startY: e.clientY, originXCm: xCm, originYCm: yCm, moved: false }
    }

    const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
        const d = drag.current
        if (!d) return
        const z = getZoom()
        const dx = (e.clientX - d.startX) / z, dy = (e.clientY - d.startY) / z
        if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true
        d.el.style.translate = `${dx}px ${dy}px`
    }

    const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
        const d = drag.current
        if (!d) return
        drag.current = null
        d.el.style.translate = ''
        if (!d.moved || pxPerCm <= 0) return
        const z = getZoom()
        const dxCm = (e.clientX - d.startX) / z / pxPerCm
        const dyCm = (e.clientY - d.startY) / z / pxPerCm
        onCommit(d.id, d.originXCm + dxCm, d.originYCm + dyCm)
    }

    // A second finger landed (pinch zoom): drop the drag, put the sticker back.
    const cancel = () => {
        const d = drag.current
        if (!d) return
        drag.current = null
        d.el.style.translate = ''
    }

    return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, cancel }
}
