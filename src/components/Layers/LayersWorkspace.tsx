import { useEffect, useRef, useState } from 'react'
import { type LayerPlacement, type Sticker } from '../../types'
import { layerBounds, layerHeight, layerService, loadLayerImages } from '../../services/layers'
import { useElementWidth } from '../../hooks/useElementWidth'
import { usePointerDrag } from '../../hooks/usePointerDrag'
import { getImageSize } from '../../utils/image'
import { stickerService } from '../../services/sticker'
import ZoomPan from '../ZoomPan/ZoomPan'
import StickerPicker from '../Canvas/StickerPicker'
import './Layers.css'

// ── Layers workspace ─────────────────────────────────────────────────────
// Left: the artboard, where layers are dragged, resized (corner handle) and
// rotated. Right: the layers sidebar (top layer first, like most design apps).
// Every change is saved straight away; the combined sticker image is rebuilt
// when you press Done (or open the sticker again).

interface LayerView { url: string, aspect: number, name: string }

interface LayersWorkspaceProps {
    sticker: Sticker
    onChange: (updated: Sticker) => void
    onBeforeChange: () => void           // record undo history
    onEditLayer: (stickerId: string) => void
    onDone: () => void
    busy: boolean
    setBusy: (text: string | null) => void
    initialSelectedStickerId?: string | null   // the layer just edited, to select again
}

export default function LayersWorkspace({ sticker, onChange, onBeforeChange, onEditLayer, onDone, busy, setBusy, initialSelectedStickerId }: LayersWorkspaceProps) {
    const layers = sticker.layers ?? []
    const art = sticker.artboard ?? { width: 1000, height: 1000 }
    const [views, setViews] = useState<Record<string, LayerView>>({})
    const [selectedId, setSelectedId] = useState<string | null>(
        layers.find((l) => l.stickerId === initialSelectedStickerId)?.id ?? layers[layers.length - 1]?.id ?? null
    )
    const [mergeIds, setMergeIds] = useState<string[]>([])
    const [isPicking, setIsPicking] = useState(false)
    const [stageRef, stageAreaWidth] = useElementWidth()
    const fileRef = useRef<HTMLInputElement>(null)
    const zoomRef = useRef(1)
    const resize = useRef<{ id: string, startX: number, startWidth: number, el: HTMLElement } | null>(null)

    // Load each layer's finished image (and its aspect ratio) whenever the set of layers changes.
    const key = layers.map((l) => l.stickerId).join(',')
    useEffect(() => {
        let cancelled = false
        const urls: string[] = []
        loadLayerImages(sticker).then((images) => {
            if (cancelled) return
            const next: Record<string, LayerView> = {}
            for (const [id, li] of Object.entries(images)) {
                const fresh = URL.createObjectURL(stickerService.getFinalImage(li.sticker))
                urls.push(fresh)
                next[id] = { url: fresh, aspect: li.aspect, name: li.sticker.name }
            }
            setViews(next)
        })
        return () => { cancelled = true; urls.forEach((u) => URL.revokeObjectURL(u)) }
    }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

    // Stage: the artboard plus a margin around it, so layers can hang over the edge.
    const margin = Math.round(Math.max(art.width, art.height) * 0.2)
    const contentW = art.width + margin * 2, contentH = art.height + margin * 2
    const maxH = typeof window !== 'undefined' ? window.innerHeight * 0.62 : 600
    const scale = stageAreaWidth > 0 ? Math.min(stageAreaWidth / contentW, maxH / contentH) : 0

    const save = async (next: LayerPlacement[]) => {
        onChange(await layerService.saveLayers(sticker, next))
    }
    const update = (id: string, patch: Partial<LayerPlacement>) => {
        void save(layers.map((l) => (l.id === id ? { ...l, ...patch } : l)))
    }

    const drag = usePointerDrag(
        scale,
        (id, x, y) => { onBeforeChange(); update(id, { x: x - margin, y: y - margin }) },
        setSelectedId,
        () => zoomRef.current
    )

    // Corner handle: drag to resize the selected layer (keeps its shape).
    const onResizeDown = (e: React.PointerEvent<HTMLElement>, l: LayerPlacement) => {
        e.stopPropagation()
        e.preventDefault()
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
        const el = e.currentTarget.parentElement as HTMLElement
        resize.current = { id: l.id, startX: e.clientX, startWidth: l.width, el }
    }
    const onResizeMove = (e: React.PointerEvent<HTMLElement>) => {
        const r = resize.current
        if (!r) return
        const w = Math.max(10, r.startWidth + (e.clientX - r.startX) / zoomRef.current / scale)
        r.el.style.scale = String(w / r.startWidth)
    }
    const onResizeUp = (e: React.PointerEvent<HTMLElement>) => {
        const r = resize.current
        if (!r) return
        resize.current = null
        r.el.style.scale = ''
        const w = Math.max(10, r.startWidth + (e.clientX - r.startX) / zoomRef.current / scale)
        const l = layers.find((x) => x.id === r.id)
        if (!l || Math.abs(w - r.startWidth) < 1) return
        onBeforeChange()
        // Grow from the center so the layer stays where it is.
        const aspect = views[l.stickerId]?.aspect ?? 1
        update(l.id, { width: w, x: l.x - (w - l.width) / 2, y: l.y - (layerHeight({ ...l, width: w }, aspect) - layerHeight(l, aspect)) / 2 })
    }

    const handleAddFiles = async (files: File[]) => {
        if (files.length === 0) return
        onBeforeChange()
        setBusy('Adding photos...')
        try {
            let current = sticker
            for (const file of files) {
                const blob = new Blob([await file.arrayBuffer()], { type: file.type })
                await getImageSize(blob) // fails early on files that aren't images
                current = await layerService.addLayerFromImage(current, blob, file.name.replace(/\.[a-z0-9]+$/i, ''))
            }
            onChange(current)
            setSelectedId(current.layers?.[current.layers.length - 1]?.id ?? null)
        } finally {
            setBusy(null)
        }
    }

    const handleAddSticker = async (source: Sticker) => {
        if (source.id === sticker.id) return
        onBeforeChange()
        const updated = await layerService.addLayerFromSticker(sticker, source)
        onChange(updated)
        setSelectedId(updated.layers?.[updated.layers.length - 1]?.id ?? null)
        setIsPicking(false)
    }

    const moveLayer = (id: string, direction: 1 | -1) => {
        const i = layers.findIndex((l) => l.id === id)
        const j = i + direction
        if (i < 0 || j < 0 || j >= layers.length) return
        onBeforeChange()
        const next = [...layers]
        ;[next[i], next[j]] = [next[j], next[i]]
        void save(next)
    }

    const handleDelete = async (id: string) => {
        if (layers.length <= 1) return
        onBeforeChange()
        onChange(await layerService.deleteLayer(sticker, id))
        setMergeIds((m) => m.filter((x) => x !== id))
        if (selectedId === id) setSelectedId(null)
    }

    const handleMerge = async () => {
        if (mergeIds.length < 2) return
        onBeforeChange()
        setBusy('Merging layers...')
        try {
            const updated = await layerService.mergeLayers(sticker, mergeIds)
            onChange(updated)
            setMergeIds([])
            // Select the new merged layer.
            const before = new Set(layers.map((l) => l.id))
            setSelectedId(updated.layers?.find((l) => !before.has(l.id))?.id ?? null)
        } finally {
            setBusy(null)
        }
    }

    const selected = layers.find((l) => l.id === selectedId) ?? null
    const selectedView = selected ? views[selected.stickerId] : undefined
    const toggleMerge = (id: string) => setMergeIds((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]))

    return (
        <div className="layers-workspace">
            <div className="layers-stage-area" ref={stageRef}>
                {scale > 0 && (
                    <ZoomPan width={contentW * scale} height={contentH * scale} scaleRef={zoomRef} onGestureStart={drag.cancel} className="layers-zoom">
                        <div className="layers-stage" style={{ width: contentW * scale, height: contentH * scale }} onPointerDown={() => setSelectedId(null)}>
                            <div className="layers-artboard checker" style={{ left: margin * scale, top: margin * scale, width: art.width * scale, height: art.height * scale }} />
                            {layers.map((l) => {
                                const v = views[l.stickerId]
                                if (!v || !l.visible) return null
                                const w = l.width * scale, h = layerHeight(l, v.aspect) * scale
                                return (
                                    <div
                                        key={l.id}
                                        className={`layer-item ${l.id === selectedId ? 'selected' : ''}`}
                                        style={{ left: (l.x + margin) * scale, top: (l.y + margin) * scale, width: w, height: h, transform: `rotate(${l.rotation}deg)` }}
                                        onPointerDown={(e) => drag.onPointerDown(e, l.id, l.x + margin, l.y + margin)}
                                        onPointerMove={drag.onPointerMove}
                                        onPointerUp={drag.onPointerUp}
                                        onPointerCancel={drag.onPointerCancel}
                                    >
                                        <img src={v.url} alt={v.name} draggable={false} />
                                        {l.id === selectedId && (
                                            <span
                                                className="layer-resize-handle"
                                                onPointerDown={(e) => onResizeDown(e, l)}
                                                onPointerMove={onResizeMove}
                                                onPointerUp={onResizeUp}
                                                onPointerCancel={onResizeUp}
                                            />
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    </ZoomPan>
                )}
                <p className="layers-hint">Drag layers to move them, the corner dot to resize. Pinch to zoom. The checkered area is the artboard; anything outside it is kept too.</p>
            </div>

            <aside className="layers-sidebar">
                <div className="layers-sidebar-head">
                    <h3>Layers</h3>
                    <div className="row">
                        <button onClick={() => fileRef.current?.click()} disabled={busy}>+ Photo</button>
                        <button onClick={() => setIsPicking(!isPicking)} disabled={busy}>+ Sticker</button>
                    </div>
                    <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                        onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void handleAddFiles(files) }} />
                </div>

                {isPicking && <StickerPicker onPick={(s) => void handleAddSticker(s)} />}

                <ul className="layer-list">
                    {[...layers].reverse().map((l) => {
                        const v = views[l.stickerId]
                        const bounds = v ? layerBounds(l, v.aspect) : null
                        return (
                            <li key={l.id} className={`layer-row ${l.id === selectedId ? 'selected' : ''}`} onClick={() => setSelectedId(l.id)}>
                                <input type="checkbox" title="Select for merging" checked={mergeIds.includes(l.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggleMerge(l.id)} />
                                <span className="layer-thumb checker">{v && <img src={v.url} alt="" />}</span>
                                <span className="layer-name" title={bounds ? `${Math.round(bounds.x2 - bounds.x1)} × ${Math.round(bounds.y2 - bounds.y1)} px` : ''}>{v?.name ?? '...'}</span>
                                <button className="icon-button" title={l.visible ? 'Hide' : 'Show'}
                                    onClick={(e) => { e.stopPropagation(); onBeforeChange(); update(l.id, { visible: !l.visible }) }}>
                                    {l.visible ? '👁' : '—'}
                                </button>
                            </li>
                        )
                    })}
                </ul>

                <button className="merge-button" onClick={() => void handleMerge()} disabled={mergeIds.length < 2 || busy}>
                    Merge {mergeIds.length >= 2 ? `${mergeIds.length} layers` : '(tick 2 or more)'}
                </button>

                {selected && selectedView && (
                    <div className="layer-props">
                        <div className="layer-props-title">{selectedView.name}</div>
                        <label>Size {Math.round(selected.width)} px
                            <input type="range" min="10" max={Math.round(Math.max(art.width, art.height) * 2)} value={Math.round(selected.width)}
                                onChange={(e) => update(selected.id, { width: Number(e.target.value) })}
                                onPointerDown={onBeforeChange} />
                        </label>
                        <label>Rotation {Math.round(selected.rotation)}°
                            <input type="range" min="-180" max="180" value={selected.rotation}
                                onChange={(e) => update(selected.id, { rotation: Number(e.target.value) })}
                                onPointerDown={onBeforeChange} />
                        </label>
                        <div className="row">
                            <button onClick={() => moveLayer(selected.id, 1)} disabled={layers[layers.length - 1]?.id === selected.id}>Up</button>
                            <button onClick={() => moveLayer(selected.id, -1)} disabled={layers[0]?.id === selected.id}>Down</button>
                            <button onClick={() => void handleDelete(selected.id)} disabled={layers.length <= 1}>Delete</button>
                        </div>
                        <button className="primary" onClick={() => onEditLayer(selected.stickerId)}>
                            Edit layer (remove BG, crop, padding...)
                        </button>
                    </div>
                )}

                <button className="primary layers-done" onClick={onDone} disabled={busy}>Done</button>
            </aside>
        </div>
    )
}
