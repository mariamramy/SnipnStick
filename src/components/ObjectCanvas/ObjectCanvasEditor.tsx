import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { type ObjectCanvas, type ObjectPlacement, type Sticker } from '../../types'
import { objectCanvasService, objectRealHeightCm } from '../../services/objectCanvas'
import { useStickerImages } from '../../hooks/useStickerImages'
import { useObjectUrl } from '../../hooks/useObjectUrl'
import { useElementWidth } from '../../hooks/useElementWidth'
import { usePointerDrag } from '../../hooks/usePointerDrag'
import StickerPicker from '../Canvas/StickerPicker'
import ZoomPan from '../ZoomPan/ZoomPan'
import { toast } from '../Feedback/feedback'
import '../Canvas/Canvas.css'

// Axis-aligned box around a rotated rectangle, in cm. Used for the overlap warning.
function boundingBox(p: ObjectPlacement, aspect: number) {
    const w = p.widthCm, h = p.widthCm / aspect
    const rad = (p.rotation * Math.PI) / 180
    const bw = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad))
    const bh = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))
    const cx = p.xCm + w / 2, cy = p.yCm + h / 2
    return { x1: cx - bw / 2, y1: cy - bh / 2, x2: cx + bw / 2, y2: cy + bh / 2 }
}

export default function ObjectCanvasEditor() {
    const { canvasId } = useParams()
    const navigate = useNavigate()
    const [canvas, setCanvas] = useState<ObjectCanvas | null | undefined>(undefined)
    const [placements, setPlacements] = useState<ObjectPlacement[]>([])
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [stageWrapRef, wrapWidth] = useElementWidth()
    const photoUrl = useObjectUrl(canvas?.photo)
    const images = useStickerImages(placements.map((p) => p.stickerId))

    useEffect(() => {
        if (!canvasId) return
        objectCanvasService.getObjectCanvas(canvasId).then((c) => {
            setCanvas(c ?? null)
            setPlacements(c?.placements ?? [])
        })
    }, [canvasId])

    // Stage size: fill the available width, but keep tall photos within ~75% of the screen height.
    const photoAspect = canvas ? canvas.photoWidthPx / canvas.photoHeightPx : 1
    const maxStageHeight = typeof window !== 'undefined' ? window.innerHeight * 0.75 : 800
    const stageWidth = Math.min(wrapWidth, maxStageHeight * photoAspect)
    const stageHeight = stageWidth / photoAspect
    const pxPerCm = canvas ? stageWidth / canvas.realWidthCm : 0

    const commit = (next: ObjectPlacement[]) => {
        setPlacements(next)
        if (canvas) void objectCanvasService.savePlacements(canvas.id, next)
    }
    const updatePlacement = (id: string, patch: Partial<ObjectPlacement>) =>
        commit(placements.map((p) => (p.id === id ? { ...p, ...patch } : p)))

    const zoomRef = useRef(1) // current pinch-zoom level, read during drags
    const drag = usePointerDrag(pxPerCm, (id, xCm, yCm) => updatePlacement(id, { xCm, yCm }), setSelectedId, () => zoomRef.current)

    const overlapping = useMemo(() => {
        const ids = new Set<string>()
        const boxes = placements
            .filter((p) => images[p.stickerId])
            .map((p) => ({ id: p.id, ...boundingBox(p, images[p.stickerId].aspect) }))
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i], b = boxes[j]
                if (a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2) { ids.add(a.id); ids.add(b.id) }
            }
        }
        return ids
    }, [placements, images])

    if (canvas === undefined) return <p className="page">Loading...</p>
    if (canvas === null) return <p className="page">Object not found.</p>

    const realHeight = objectRealHeightCm(canvas)
    const selected = placements.find((p) => p.id === selectedId) ?? null
    const selectedImage = selected ? images[selected.stickerId] : undefined

    const addSticker = (s: Sticker) => {
        const widthCm = Math.min(5, canvas.realWidthCm / 3)
        const aspect = s.widthPx / s.heightPx || 1
        const p = objectCanvasService.newPlacement(s.id, (canvas.realWidthCm - widthCm) / 2, (realHeight - widthCm / aspect) / 2, widthCm)
        commit([...placements, p])
        setSelectedId(p.id)
    }

    // Array order is stacking order: later items are drawn on top.
    const moveLayer = (direction: 1 | -1) => {
        if (!selected) return
        const i = placements.findIndex((p) => p.id === selected.id)
        const j = i + direction
        if (j < 0 || j >= placements.length) return
        const next = [...placements]
        ;[next[i], next[j]] = [next[j], next[i]]
        commit(next)
    }

    const saveSettings = async (patch: Partial<ObjectCanvas>) => {
        await objectCanvasService.updateObjectCanvas(canvas.id, patch)
        setCanvas({ ...canvas, ...patch })
    }

    const handleDeleteCanvas = async () => {
        const copy = { ...canvas }
        await objectCanvasService.deleteObjectCanvas(canvas.id)
        navigate('/objects')
        toast(`Deleted "${copy.name}"`, { label: 'Undo', run: async () => { await objectCanvasService.restoreObjectCanvas(copy); navigate(`/objects/${copy.id}`) } })
    }

    return (
        <div>
            <div className="editor-header">
                <button onClick={() => navigate('/objects')}>← Objects</button>
                <h2>{canvas.name}</h2>
                <span className="muted small">{canvas.realWidthCm.toFixed(1)} × {realHeight.toFixed(1)} cm</span>
            </div>
            <div className="editor-layout">
                <div className="stage-wrap" ref={stageWrapRef}>
                    {stageWidth > 0 && (
                        <ZoomPan width={stageWidth} height={stageHeight} scaleRef={zoomRef} onGestureStart={drag.cancel} doubleTapZoom>
                        <div className="stage" style={{ width: stageWidth, height: stageHeight }} onPointerDown={() => setSelectedId(null)}>
                            {photoUrl && <img className="stage-photo" src={photoUrl} alt="" draggable={false} />}
                            {placements.map((p) => {
                                const img = images[p.stickerId]
                                if (!img) return null
                                const classes = ['placed', p.id === selectedId ? 'selected' : '', overlapping.has(p.id) ? 'overlap' : ''].join(' ')
                                return (
                                    <div
                                        key={p.id}
                                        className={classes}
                                        style={{
                                            left: p.xCm * pxPerCm,
                                            top: p.yCm * pxPerCm,
                                            width: p.widthCm * pxPerCm,
                                            height: (p.widthCm / img.aspect) * pxPerCm,
                                            transform: `rotate(${p.rotation}deg)`
                                        }}
                                        onPointerDown={(e) => drag.onPointerDown(e, p.id, p.xCm, p.yCm)}
                                        onPointerMove={drag.onPointerMove}
                                        onPointerUp={drag.onPointerUp}
                                        onPointerCancel={drag.onPointerCancel}
                                    >
                                        <img src={img.url} alt={img.sticker.name} draggable={false} />
                                    </div>
                                )
                            })}
                        </div>
                        </ZoomPan>
                    )}
                    {overlapping.size > 0 && <p className="warn small" style={{ marginTop: 8 }}>Some stickers overlap (orange outline).</p>}
                </div>

                <div className="side-panel">
                    {selected && selectedImage && (
                        <div className="panel-section">
                            <h3>{selectedImage.sticker.name}</h3>
                            <div className="row">
                                <label className="field">Width (cm)
                                    <input type="number" min="0.1" step="0.1" value={Number(selected.widthCm.toFixed(2))}
                                        onChange={(e) => { const v = Number(e.target.value); if (v > 0) updatePlacement(selected.id, { widthCm: v }) }} />
                                </label>
                                <label className="field">Height (cm)
                                    <input type="number" min="0.1" step="0.1" value={Number((selected.widthCm / selectedImage.aspect).toFixed(2))}
                                        onChange={(e) => { const v = Number(e.target.value); if (v > 0) updatePlacement(selected.id, { widthCm: v * selectedImage.aspect }) }} />
                                </label>
                            </div>
                            <label className="field">Rotation: {Math.round(selected.rotation)}°
                                <input type="range" min="-180" max="180" value={selected.rotation}
                                    onChange={(e) => updatePlacement(selected.id, { rotation: Number(e.target.value) })} />
                            </label>
                            <div className="row">
                                <button onClick={() => moveLayer(1)}>Bring forward</button>
                                <button onClick={() => moveLayer(-1)}>Send back</button>
                            </div>
                            <div className="row">
                                <button onClick={() => {
                                    const copy = { ...objectCanvasService.newPlacement(selected.stickerId, selected.xCm + 1, selected.yCm + 1, selected.widthCm), rotation: selected.rotation }
                                    commit([...placements, copy]); setSelectedId(copy.id)
                                }}>Duplicate</button>
                                <button onClick={() => { commit(placements.filter((p) => p.id !== selected.id)); setSelectedId(null) }}>Remove</button>
                            </div>
                        </div>
                    )}
                    <div className="panel-section">
                        <h3>Add a sticker</h3>
                        <StickerPicker onPick={addSticker} />
                    </div>
                    <div className="panel-section">
                        <h3>Object settings</h3>
                        <label className="field">Name
                            <input type="text" defaultValue={canvas.name} onBlur={(e) => e.target.value.trim() && void saveSettings({ name: e.target.value.trim() })} />
                        </label>
                        <label className="field">Real width of the photo (cm)
                            <input type="number" min="0.1" step="0.1" defaultValue={canvas.realWidthCm}
                                onBlur={(e) => { const v = Number(e.target.value); if (v > 0) void saveSettings({ realWidthCm: v }) }} />
                        </label>
                        <p className="muted small">Stickers keep their size in cm; changing the width rescales the photo around them.</p>
                        <button onClick={() => void handleDeleteCanvas()}>Delete object</button>
                    </div>
                </div>
            </div>
        </div>
    )
}
