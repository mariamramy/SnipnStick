import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { type ObjectCanvas, type PrintCanvas, type PrintPlacement, type Sticker } from '../../types'
import { autoPack, effectiveDpi, footprintCm, placementHeightCm, printCanvasService } from '../../services/printCanvas'
import { objectCanvasService } from '../../services/objectCanvas'
import { stickerService } from '../../services/sticker'
import { exportDpi, exportPDF, exportPNG, exportSVGCutPaths } from '../../services/printExport'
import { useStickerImages } from '../../hooks/useStickerImages'
import { useElementWidth } from '../../hooks/useElementWidth'
import { usePointerDrag } from '../../hooks/usePointerDrag'
import { downloadBlob, safeFileName } from '../../utils/image'
import StickerPicker from '../Canvas/StickerPicker'
import ZoomPan from '../ZoomPan/ZoomPan'
import { toast } from '../Feedback/feedback'
import '../Canvas/Canvas.css'

function dpiClass(dpi: number): string {
    return dpi >= 200 ? 'dpi-good' : dpi >= 100 ? 'dpi-ok' : 'dpi-low'
}

export default function PrintCanvasEditor() {
    const { sheetId } = useParams()
    const navigate = useNavigate()
    const [sheet, setSheet] = useState<PrintCanvas | null | undefined>(undefined)
    const [placements, setPlacements] = useState<PrintPlacement[]>([])
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [pending, setPending] = useState<Sticker | null>(null)
    const [addWidth, setAddWidth] = useState('5')
    const [addQty, setAddQty] = useState('1')
    const [objects, setObjects] = useState<ObjectCanvas[]>([])
    const [objectId, setObjectId] = useState('')
    const [message, setMessage] = useState<{ text: string, kind: 'muted' | 'warn' | 'error' } | null>(null)
    const [unplaced, setUnplaced] = useState<Set<string>>(new Set())
    const [busy, setBusy] = useState<string | null>(null)
    const [stageWrapRef, wrapWidth] = useElementWidth()
    const images = useStickerImages(placements.map((p) => p.stickerId))

    useEffect(() => {
        if (!sheetId) return
        printCanvasService.getPrintCanvas(sheetId).then((s) => {
            setSheet(s ?? null)
            setPlacements(s?.placements ?? [])
        })
        objectCanvasService.getObjectCanvases().then((list) => {
            setObjects(list)
            setObjectId(list[0]?.id ?? '')
        })
    }, [sheetId])

    const aspects = useMemo(() => {
        const a: Record<string, number> = {}
        for (const [id, img] of Object.entries(images)) a[id] = img.aspect
        return a
    }, [images])

    // Problems: a sticker outside the printable area, or two stickers overlapping.
    const problems = useMemo(() => {
        const ids = new Set<string>()
        if (!sheet) return ids
        const m = sheet.marginMm / 10
        const boxes = placements.filter((p) => aspects[p.stickerId]).map((p) => {
            const fp = footprintCm(p, aspects[p.stickerId])
            return { id: p.id, x1: p.xCm, y1: p.yCm, x2: p.xCm + fp.w, y2: p.yCm + fp.h }
        })
        const tol = 0.001
        for (const b of boxes) {
            if (b.x1 < m - tol || b.y1 < m - tol || b.x2 > sheet.widthCm - m + tol || b.y2 > sheet.heightCm - m + tol) ids.add(b.id)
        }
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i], b = boxes[j]
                if (a.x1 < b.x2 - tol && b.x1 < a.x2 - tol && a.y1 < b.y2 - tol && b.y1 < a.y2 - tol) { ids.add(a.id); ids.add(b.id) }
            }
        }
        return ids
    }, [placements, aspects, sheet])

    const sheetAspect = sheet ? sheet.widthCm / sheet.heightCm : 1
    const maxStageHeight = typeof window !== 'undefined' ? window.innerHeight * 0.8 : 900
    const stageWidth = Math.min(wrapWidth, maxStageHeight * sheetAspect)
    const pxPerCm = sheet ? stageWidth / sheet.widthCm : 0

    const commit = (next: PrintPlacement[]) => {
        setPlacements(next)
        if (sheet) void printCanvasService.savePlacements(sheet.id, next)
    }
    const updatePlacement = (id: string, patch: Partial<PrintPlacement>) =>
        commit(placements.map((p) => (p.id === id ? { ...p, ...patch } : p)))

    const zoomRef = useRef(1) // current pinch-zoom level, read during drags
    const drag = usePointerDrag(pxPerCm, (id, xCm, yCm) => updatePlacement(id, { xCm, yCm }), setSelectedId, () => zoomRef.current)

    if (sheet === undefined) return <p className="page">Loading...</p>
    if (sheet === null) return <p className="page">Sheet not found.</p>

    const marginCm = sheet.marginMm / 10
    const printableW = sheet.widthCm - marginCm * 2
    const printableH = sheet.heightCm - marginCm * 2
    const coverage = placements.reduce((sum, p) => {
        const a = aspects[p.stickerId]
        return a ? sum + p.widthCm * placementHeightCm(p, a) : sum
    }, 0) / (sheet.widthCm * sheet.heightCm) * 100

    const fitsOnSheet = (widthCm: number, aspect: number) => {
        const h = widthCm / aspect
        return (widthCm <= printableW && h <= printableH) || (h <= printableW && widthCm <= printableH)
    }

    // New stickers go in a staggered column at the top-left; "Auto arrange" tidies them up.
    const addPlacements = (items: { stickerId: string, widthCm: number, rotated?: boolean }[]) => {
        const base = placements.length
        const added = items.map((it, i) => ({
            ...printCanvasService.newPlacement(it.stickerId, it.widthCm, marginCm + ((base + i) % 8) * 0.6, marginCm + ((base + i) % 8) * 0.6),
            rotated: it.rotated ?? false
        }))
        commit([...placements, ...added])
        return added
    }

    const handleAddFromLibrary = () => {
        if (!pending) return
        const width = Number(addWidth), qty = Math.max(1, Math.min(200, Math.round(Number(addQty))))
        const aspect = pending.widthPx / pending.heightPx || 1
        if (!(width > 0)) return setMessage({ text: 'Enter a width in cm.', kind: 'error' })
        if (!fitsOnSheet(width, aspect)) {
            return setMessage({ text: `This sticker is too large for the current sheet ("${pending.name}" at ${width} × ${(width / aspect).toFixed(1)} cm).`, kind: 'error' })
        }
        addPlacements(Array.from({ length: qty }, () => ({ stickerId: pending.id, widthCm: width })))
        setMessage({ text: `Added ${qty} × ${pending.name}. Tap Auto arrange to pack them.`, kind: 'muted' })
    }

    const handleAddFromObject = async () => {
        // Re-read the object: it may have changed since this screen opened.
        const obj = await objectCanvasService.getObjectCanvas(objectId)
        if (!obj || obj.placements.length === 0) return setMessage({ text: 'That object has no stickers on it yet.', kind: 'warn' })
        // Sizes carry over exactly: real-world width in cm is the same on any canvas.
        const tooBig: string[] = []
        const items: { stickerId: string, widthCm: number }[] = []
        for (const p of obj.placements) {
            const s = await stickerService.getStickerById(p.stickerId)
            if (!s) continue
            if (!fitsOnSheet(p.widthCm, s.widthPx / s.heightPx || 1)) { tooBig.push(s.name); continue }
            items.push({ stickerId: p.stickerId, widthCm: p.widthCm })
        }
        addPlacements(items)
        setMessage({
            text: `Added ${items.length} sticker${items.length === 1 ? '' : 's'} from "${obj.name}" at their real sizes.` + (tooBig.length ? ` Too large for this sheet: ${tooBig.join(', ')}.` : ''),
            kind: tooBig.length ? 'warn' : 'muted'
        })
    }

    const handleAutoArrange = () => {
        const result = autoPack({ ...sheet, placements }, aspects)
        commit(result.placements)
        setUnplaced(new Set(result.unplacedIds))
        if (result.unplacedIds.length) {
            const names = [...new Set(result.unplacedIds.map((id) => {
                const p = placements.find((x) => x.id === id)
                return p ? images[p.stickerId]?.sticker.name : ''
            }))].filter(Boolean)
            setMessage({ text: `${result.unplacedIds.length} sticker${result.unplacedIds.length === 1 ? '' : 's'} did not fit: ${names.join(', ')}. They are outlined in red.`, kind: 'warn' })
        } else {
            setMessage({ text: 'Arranged.', kind: 'muted' })
        }
    }

    const runExport = async (kind: 'png' | 'pdf' | 'svg') => {
        setBusy(kind)
        try {
            const current = { ...sheet, placements }
            const base = safeFileName(sheet.name, 'sheet')
            if (kind === 'png') {
                const { blob } = await exportPNG(current)
                downloadBlob(blob, `${base}.png`)
            } else if (kind === 'pdf') {
                const { blob } = await exportPDF(current)
                downloadBlob(blob, `${base}.pdf`)
            } else {
                downloadBlob(await exportSVGCutPaths(current), `${base}-cut.svg`)
            }
        } catch (err) {
            setMessage({ text: `Export failed: ${err instanceof Error ? err.message : String(err)}`, kind: 'error' })
        } finally {
            setBusy(null)
        }
    }

    const saveSettings = async (patch: Partial<PrintCanvas>) => {
        await printCanvasService.updatePrintCanvas(sheet.id, patch)
        setSheet({ ...sheet, ...patch })
    }

    const handleDeleteSheet = async () => {
        const copy = { ...sheet, placements }
        await printCanvasService.deletePrintCanvas(sheet.id)
        navigate('/print')
        toast(`Deleted "${copy.name}"`, { label: 'Undo', run: async () => { await printCanvasService.restorePrintCanvas(copy); navigate(`/print/${copy.id}`) } })
    }

    const selected = placements.find((p) => p.id === selectedId) ?? null
    const selectedImage = selected ? images[selected.stickerId] : undefined
    const realDpi = exportDpi({ ...sheet, placements })

    return (
        <div>
            <div className="editor-header">
                <button onClick={() => navigate('/print')}>← Sheets</button>
                <h2>{sheet.name}</h2>
                <span className="muted small">{sheet.widthCm} × {sheet.heightCm} cm · coverage {coverage.toFixed(1)}%</span>
            </div>
            <div className="editor-layout">
                <div className="stage-wrap" ref={stageWrapRef}>
                    {stageWidth > 0 && (
                        <ZoomPan width={stageWidth} height={stageWidth / sheetAspect} scaleRef={zoomRef} onGestureStart={drag.cancel} doubleTapZoom>
                        <div className="stage" style={{ width: stageWidth, height: stageWidth / sheetAspect, background: '#fff' }} onPointerDown={() => setSelectedId(null)}>
                            <div className="margin-guide" style={{ left: marginCm * pxPerCm, top: marginCm * pxPerCm, width: printableW * pxPerCm, height: printableH * pxPerCm }} />
                            {placements.map((p) => {
                                const img = images[p.stickerId]
                                if (!img) return null
                                const w = p.widthCm * pxPerCm
                                const h = placementHeightCm(p, img.aspect) * pxPerCm
                                const fp = footprintCm(p, img.aspect)
                                const bad = problems.has(p.id) || unplaced.has(p.id)
                                const classes = ['placed', p.id === selectedId ? 'selected' : '', bad ? 'problem' : ''].join(' ')
                                return (
                                    <div
                                        key={p.id}
                                        className={classes}
                                        style={{ left: p.xCm * pxPerCm, top: p.yCm * pxPerCm, width: fp.w * pxPerCm, height: fp.h * pxPerCm }}
                                        onPointerDown={(e) => drag.onPointerDown(e, p.id, p.xCm, p.yCm)}
                                        onPointerMove={drag.onPointerMove}
                                        onPointerUp={drag.onPointerUp}
                                        onPointerCancel={drag.onPointerCancel}
                                    >
                                        <img
                                            src={img.url}
                                            alt={img.sticker.name}
                                            draggable={false}
                                            style={{
                                                position: 'absolute', left: 0, top: 0, width: w, height: h,
                                                transformOrigin: '0 0',
                                                transform: p.rotated ? `translateX(${h}px) rotate(90deg)` : undefined
                                            }}
                                        />
                                        <span className={`dpi-dot ${dpiClass(effectiveDpi(p, img.widthPx))}`} />
                                    </div>
                                )
                            })}
                        </div>
                        </ZoomPan>
                    )}
                    <p className="muted small" style={{ marginTop: 8 }}>
                        Dots show print sharpness: green 200+ dpi, yellow 100–200, red under 100. Red outline: outside the margin, overlapping, or didn't fit.
                    </p>
                    {message && <p className={`${message.kind} small`} style={{ marginTop: 6 }}>{message.text}</p>}
                </div>

                <div className="side-panel">
                    <div className="panel-section">
                        <h3>Arrange and export</h3>
                        <div className="row">
                            <button onClick={handleAutoArrange} disabled={placements.length === 0}>Auto arrange</button>
                            <button onClick={() => { const before = placements; commit([]); setUnplaced(new Set()); toast('Sheet cleared', { label: 'Undo', run: () => commit(before) }) }} disabled={placements.length === 0}>Clear</button>
                        </div>
                        <div className="row">
                            <button onClick={() => void runExport('png')} disabled={!!busy || placements.length === 0}>{busy === 'png' ? 'Exporting...' : 'PNG'}</button>
                            <button onClick={() => void runExport('pdf')} disabled={!!busy || placements.length === 0}>{busy === 'pdf' ? 'Exporting...' : 'PDF + crop marks'}</button>
                            <button onClick={() => void runExport('svg')} disabled={!!busy || placements.length === 0}>{busy === 'svg' ? 'Tracing...' : 'SVG cut path'}</button>
                        </div>
                        {realDpi < sheet.dpi && <p className="warn small">This sheet exports at {realDpi} dpi instead of {sheet.dpi}: iPad Safari can't draw a bigger image.</p>}
                    </div>

                    {selected && selectedImage && (
                        <div className="panel-section">
                            <h3>{selectedImage.sticker.name}</h3>
                            <div className="row">
                                <label className="field">Width (cm)
                                    <input type="number" min="0.1" step="0.1" value={Number(selected.widthCm.toFixed(2))}
                                        onChange={(e) => { const v = Number(e.target.value); if (v > 0) updatePlacement(selected.id, { widthCm: v }) }} />
                                </label>
                                <label className="field">Height (cm)
                                    <input type="number" min="0.1" step="0.1" value={Number(placementHeightCm(selected, selectedImage.aspect).toFixed(2))}
                                        onChange={(e) => { const v = Number(e.target.value); if (v > 0) updatePlacement(selected.id, { widthCm: v * selectedImage.aspect }) }} />
                                </label>
                            </div>
                            <p className="muted small">Prints at {Math.round(effectiveDpi(selected, selectedImage.widthPx))} dpi at this size.</p>
                            <div className="row">
                                <button onClick={() => updatePlacement(selected.id, { rotated: !selected.rotated })}>Rotate 90°</button>
                                <button onClick={() => {
                                    const [copy] = addPlacements([{ stickerId: selected.stickerId, widthCm: selected.widthCm, rotated: selected.rotated }])
                                    setSelectedId(copy.id)
                                }}>Duplicate</button>
                                <button onClick={() => { commit(placements.filter((p) => p.id !== selected.id)); setSelectedId(null) }}>Remove</button>
                            </div>
                        </div>
                    )}

                    <div className="panel-section">
                        <h3>Add from library</h3>
                        <StickerPicker onPick={setPending} selectedId={pending?.id} />
                        {pending && (
                            <>
                                <div className="row">
                                    <label className="field">Width (cm)
                                        <input type="number" min="0.1" step="0.1" value={addWidth} onChange={(e) => setAddWidth(e.target.value)} />
                                    </label>
                                    <label className="field">Copies
                                        <input type="number" min="1" max="200" value={addQty} onChange={(e) => setAddQty(e.target.value)} />
                                    </label>
                                </div>
                                <button onClick={handleAddFromLibrary}>Add {pending.name}</button>
                            </>
                        )}
                    </div>

                    <div className="panel-section">
                        <h3>Add from an object</h3>
                        {objects.length === 0 ? (
                            <p className="muted small">No objects yet. Stickers placed on an object come over at the same real size.</p>
                        ) : (
                            <>
                                <select value={objectId} onChange={(e) => setObjectId(e.target.value)}>
                                    {objects.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.placements.length})</option>)}
                                </select>
                                <button onClick={() => void handleAddFromObject()}>Add its stickers at real size</button>
                            </>
                        )}
                    </div>

                    <div className="panel-section">
                        <h3>Sheet settings</h3>
                        <label className="field">Name
                            <input type="text" defaultValue={sheet.name} onBlur={(e) => e.target.value.trim() && void saveSettings({ name: e.target.value.trim() })} />
                        </label>
                        <div className="row">
                            <label className="field">DPI
                                <input type="number" defaultValue={sheet.dpi} onBlur={(e) => { const v = Number(e.target.value); if (v >= 72 && v <= 1200) void saveSettings({ dpi: v }) }} />
                            </label>
                            <label className="field">Margin (mm)
                                <input type="number" step="0.5" defaultValue={sheet.marginMm} onBlur={(e) => { const v = Number(e.target.value); if (v >= 0) void saveSettings({ marginMm: v }) }} />
                            </label>
                            <label className="field">Spacing (mm)
                                <input type="number" step="0.5" defaultValue={sheet.spacingMm} onBlur={(e) => { const v = Number(e.target.value); if (v >= 0) void saveSettings({ spacingMm: v }) }} />
                            </label>
                        </div>
                        <button onClick={() => void handleDeleteSheet()}>Delete sheet</button>
                    </div>
                </div>
            </div>
        </div>
    )
}
