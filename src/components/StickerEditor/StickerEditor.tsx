import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { stickerService } from '../../services/sticker'
import { folderService } from '../../services/folder'
import { type Folder, type Sticker, type StyleSettings } from '../../types'
import { useObjectUrl } from '../../hooks/useObjectUrl'
import { canvasToBlob, downloadBlob, loadImage, safeFileName } from '../../utils/image'
import EnhancementPanel from '../Enhancement/EnhancementPanel'
import './StickerEditor.css'

const DEFAULT_STYLE_SETTINGS: StyleSettings = {
    paddingPx: 0,
    paddingColor: '#ffffff',
    outlineColor: '#000000',
    outlineWidthPx: 0,
    cornerStyle: 'sharp'
}

type Mode = 'view' | 'brush' | 'enhance' | 'style'

export default function StickerEditor() {
    const { stickerId } = useParams()
    const navigate = useNavigate()
    const [sticker, setSticker] = useState<Sticker | null | undefined>(undefined)
    const [folders, setFolders] = useState<Folder[]>([])
    const [mode, setMode] = useState<Mode>('view')
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState('')
    const [isErasing, setIsErasing] = useState(true)
    const [brushSize, setBrushSize] = useState(20)
    const [brushOpacity, setBrushOpacity] = useState(0.6)
    const [history, setHistory] = useState<Sticker[]>([])
    const [styleSettings, setStyleSettings] = useState<StyleSettings>(DEFAULT_STYLE_SETTINGS)
    const [enhancePreview, setEnhancePreview] = useState<Blob | null>(null)
    const [isRenaming, setIsRenaming] = useState(false)
    const [nameDraft, setNameDraft] = useState('')
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const restoreCanvasRef = useRef<HTMLCanvasElement | null>(null)
    const isDrawing = useRef(false)
    const lastPoint = useRef<{ x: number, y: number } | null>(null)
    const brushStartSnapshot = useRef<Sticker | null>(null)

    const displayBlob = sticker
        ? (mode === 'enhance' && enhancePreview) ? enhancePreview : stickerService.getFinalImage(sticker)
        : null
    const displayUrl = useObjectUrl(displayBlob)

    useEffect(() => {
        async function load() {
            if (!stickerId) return
            const data = await stickerService.getStickerById(stickerId)
            setSticker(data ?? null)
            setHistory([])
            setStyleSettings(data?.styleSettings ?? DEFAULT_STYLE_SETTINGS)
            setFolders(await folderService.getAllFolders())
        }
        void load()
    }, [stickerId])

    // Brush canvas. Rule: the brush edits the CUT-OUT (bgRemovedPng), never the
    // styled or enhanced image. Those are rebuilt from the cut-out afterwards.
    // (Editing the styled image would bake the padding into the cut-out, and its
    // size wouldn't line up with the original any more, which breaks Restore.)
    const cutoutBlob = sticker ? stickerService.getCutoutImage(sticker) : null
    const originalBlob = sticker?.originalPng ?? null
    useEffect(() => {
        if (mode !== 'brush' || !cutoutBlob || !originalBlob || !canvasRef.current) return
        let cancelled = false
        const canvas = canvasRef.current
        async function draw() {
            const [top, original] = await Promise.all([loadImage(cutoutBlob!), loadImage(originalBlob!)])
            if (cancelled) return
            const ctx = canvas.getContext('2d')
            if (!ctx) return
            canvas.width = top.naturalWidth
            canvas.height = top.naturalHeight

            // Off-screen copy of the original photo. "Restore" paints from it.
            const restoreCanvas = document.createElement('canvas')
            restoreCanvas.width = canvas.width
            restoreCanvas.height = canvas.height
            restoreCanvas.getContext('2d')?.drawImage(original, 0, 0, canvas.width, canvas.height)
            restoreCanvasRef.current = restoreCanvas

            ctx.clearRect(0, 0, canvas.width, canvas.height)
            ctx.drawImage(top, 0, 0)
        }
        void draw()
        return () => { cancelled = true }
    }, [mode, cutoutBlob, originalBlob])

    const recordHistory = () => {
        if (!sticker) return
        setHistory((prev) => [...prev.slice(-19), { ...sticker }]) // keep the last 20 steps
    }

    // ── Brush (pointer events: mouse, finger and Apple Pencil) ──
    const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current!
        const rect = canvas.getBoundingClientRect()
        return {
            x: (e.clientX - rect.left) * (canvas.width / rect.width),
            y: (e.clientY - rect.top) * (canvas.height / rect.height)
        }
    }

    const dab = (ctx: CanvasRenderingContext2D, x: number, y: number) => {
        if (isErasing) {
            ctx.globalAlpha = brushOpacity
            ctx.globalCompositeOperation = 'destination-out'
            ctx.beginPath()
            ctx.arc(x, y, brushSize, 0, Math.PI * 2)
            ctx.fill()
        } else if (restoreCanvasRef.current) {
            ctx.save()
            ctx.beginPath()
            ctx.arc(x, y, brushSize, 0, Math.PI * 2)
            ctx.clip()
            ctx.globalAlpha = brushOpacity
            ctx.drawImage(restoreCanvasRef.current, 0, 0)
            ctx.restore()
        }
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = 1
    }

    const paint = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isDrawing.current || !canvasRef.current) return
        const ctx = canvasRef.current.getContext('2d')
        if (!ctx) return
        const p = toCanvasPoint(e)
        // A fast finger skips pixels between events, so fill the gap with dabs
        // spaced a quarter of the brush apart. Otherwise strokes look dotted.
        const from = lastPoint.current ?? p
        const dist = Math.hypot(p.x - from.x, p.y - from.y)
        const steps = Math.max(1, Math.ceil(dist / Math.max(1, brushSize / 4)))
        for (let i = 1; i <= steps; i++) {
            dab(ctx, from.x + ((p.x - from.x) * i) / steps, from.y + ((p.y - from.y) * i) / steps)
        }
        lastPoint.current = p
    }

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (mode !== 'brush' || !sticker) return
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* fine without capture */ }
        recordHistory()
        isDrawing.current = true
        lastPoint.current = null
        paint(e)
    }

    // Each finished stroke is saved straight away (only the cut-out; the later
    // stages are rebuilt once, when the brush is closed).
    const handlePointerUp = async () => {
        if (!isDrawing.current || !canvasRef.current || !sticker) return
        isDrawing.current = false
        lastPoint.current = null
        const blob = await canvasToBlob(canvasRef.current)
        const updated = { ...sticker, bgRemovedPng: blob }
        await stickerService.updateSticker(updated)
        setSticker(updated)
    }

    const startBrush = () => {
        if (!sticker) return
        brushStartSnapshot.current = { ...sticker }
        setMode('brush')
    }

    const finishBrush = async () => {
        if (!sticker) return
        setBusy('Updating sticker...')
        try {
            setSticker(await stickerService.saveCutout(sticker, stickerService.getCutoutImage(sticker)))
        } finally {
            setBusy(null)
            setMode('view')
        }
    }

    const cancelBrush = async () => {
        const snapshot = brushStartSnapshot.current
        if (snapshot) {
            await stickerService.updateSticker(snapshot)
            setSticker(snapshot)
        }
        setMode('view')
    }

    // ── Pipeline actions ──
    const handleRemoveBg = async () => {
        if (!sticker) return
        recordHistory()
        setError('')
        setBusy('Loading background removal...')
        try {
            const { removeBackground } = await import('@imgly/background-removal')
            const result = await removeBackground(sticker.originalPng, {
                progress: (key: string, current: number, total: number) => {
                    if (key.startsWith('fetch') && total > 0) setBusy(`Downloading AI model... ${Math.round((current / total) * 100)}%`)
                    else if (key.startsWith('compute')) setBusy('Removing background...')
                }
            })
            const blob = new Blob([await result.arrayBuffer()], { type: 'image/png' })
            setSticker(await stickerService.saveCutout(sticker, blob, true))
        } catch (err) {
            setError(`Background removal failed: ${err instanceof Error ? err.message : String(err)}. The first run needs an internet connection to download the AI model.`)
        } finally {
            setBusy(null)
        }
    }

    const handleUndo = async () => {
        if (!sticker || history.length === 0) return
        const previous = history[history.length - 1]
        setHistory(history.slice(0, -1))
        await stickerService.updateSticker(previous)
        setSticker(previous)
        setStyleSettings(previous.styleSettings ?? DEFAULT_STYLE_SETTINGS)
    }

    const handleApplyStyle = async () => {
        if (!sticker) return
        recordHistory()
        setBusy('Applying style...')
        try {
            setSticker(await stickerService.saveStyle(sticker, styleSettings))
        } finally {
            setBusy(null)
        }
    }

    const handleRemoveStyle = async () => {
        if (!sticker) return
        recordHistory()
        setBusy('Removing style...')
        try {
            setSticker(await stickerService.saveStyle(sticker, null))
            setStyleSettings(DEFAULT_STYLE_SETTINGS)
        } finally {
            setBusy(null)
        }
    }

    // ── Library actions ──
    const handleRename = async () => {
        if (!sticker) return
        const name = nameDraft.trim()
        setIsRenaming(false)
        if (!name || name === sticker.name) return
        await stickerService.renameSticker(sticker.id, name)
        setSticker({ ...sticker, name })
    }

    const handleMove = async (folderId: string) => {
        if (!sticker) return
        await stickerService.moveSticker(sticker.id, folderId)
        setSticker({ ...sticker, folderId })
    }

    const handleDuplicate = async () => {
        if (!sticker) return
        const copy = await stickerService.duplicateSticker(sticker.id)
        if (copy) navigate(`/sticker/${copy.id}`, { replace: true })
    }

    const handleDeleteSticker = async () => {
        if (!sticker) return
        const uses = await stickerService.countCanvasUses(sticker.id)
        const warning = uses > 0
            ? `"${sticker.name}" is used on ${uses} object/print sheet${uses === 1 ? '' : 's'}. Delete it and remove it from them?`
            : `Delete "${sticker.name}"?`
        if (!window.confirm(warning)) return
        await stickerService.deleteSticker(sticker.id)
        navigate(sticker.folderId ? `/folder/${sticker.folderId}` : '/')
    }

    if (sticker === undefined) return <p className="sticker-editor-message">Loading...</p>
    if (sticker === null) return <p className="sticker-editor-message">Sticker not found.</p>

    const backTo = sticker.folderId ? `/folder/${sticker.folderId}` : '/'

    return (
        <div className="sticker-editor">
            <div className="sticker-editor-header">
                <button onClick={() => navigate(backTo)}>← Back</button>
                {isRenaming ? (
                    <input
                        autoFocus
                        type="text"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onBlur={() => void handleRename()}
                        onKeyDown={(e) => { if (e.key === 'Enter') void handleRename(); if (e.key === 'Escape') setIsRenaming(false) }}
                    />
                ) : (
                    <h2 onClick={() => { setNameDraft(sticker.name); setIsRenaming(true) }} title="Tap to rename">{sticker.name}</h2>
                )}
                <div className="sticker-editor-header-actions">
                    <select value={sticker.folderId ?? ''} onChange={(e) => void handleMove(e.target.value)} aria-label="Folder">
                        {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                    <button onClick={() => downloadBlob(stickerService.getFinalImage(sticker), `${safeFileName(sticker.name)}.png`)}>Save PNG</button>
                    <button onClick={() => void handleDuplicate()}>Duplicate</button>
                    <button className="delete-button" onClick={() => void handleDeleteSticker()}>Delete</button>
                </div>
            </div>

            <div className="sticker-editor-canvas checker-area">
                {mode === 'brush' ? (
                    <canvas
                        ref={canvasRef}
                        onPointerDown={handlePointerDown}
                        onPointerMove={paint}
                        onPointerUp={() => void handlePointerUp()}
                        onPointerCancel={() => void handlePointerUp()}
                        className="sticker-editor-canvas-surface"
                    />
                ) : (
                    displayUrl && <img src={displayUrl} alt={sticker.name} />
                )}
            </div>

            <div className="sticker-editor-toolbar">
                {busy && <p className="sticker-editor-status">{busy}</p>}
                {error && <p className="sticker-editor-error">{error}</p>}

                {mode === 'view' && (
                    <div className="toolbar-row">
                        <button onClick={() => void handleUndo()} disabled={history.length === 0 || !!busy}>Undo</button>
                        <button onClick={() => void handleRemoveBg()} disabled={!!busy}>
                            {sticker.bgRemovedRawPng ? 'Redo background removal' : 'Remove background'}
                        </button>
                        <button onClick={startBrush} disabled={!!busy}>Touch up</button>
                        <button onClick={() => setMode('enhance')} disabled={!!busy}>Enhance{sticker.enhancedPng ? ' ✓' : ''}</button>
                        <button onClick={() => setMode('style')} disabled={!!busy}>Die-cut style{sticker.styledPng ? ' ✓' : ''}</button>
                    </div>
                )}

                {mode === 'brush' && (
                    <div className="toolbar-row">
                        <button className={`toolbar-toggle-button ${isErasing ? 'active' : ''}`} onClick={() => setIsErasing(true)}>Erase</button>
                        <button className={`toolbar-toggle-button ${isErasing ? '' : 'active'}`} onClick={() => setIsErasing(false)}>Restore</button>
                        <label>Size
                            <input type="range" min="1" max="100" value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} />
                        </label>
                        <label>Opacity
                            <input type="range" min="0" max="100" step="1" value={Math.round(brushOpacity * 100)} onChange={(e) => setBrushOpacity(Number(e.target.value) / 100)} />
                        </label>
                        <button onClick={() => void handleUndo()} disabled={history.length === 0}>Undo stroke</button>
                        <button onClick={() => void cancelBrush()}>Cancel</button>
                        <button className="primary" onClick={() => void finishBrush()} disabled={!!busy}>Done</button>
                    </div>
                )}

                {mode === 'enhance' && (
                    <EnhancementPanel
                        sticker={sticker}
                        onPreview={setEnhancePreview}
                        onBeforeChange={recordHistory}
                        onSaved={setSticker}
                        onClose={() => setMode('view')}
                    />
                )}

                {mode === 'style' && (
                    <div className="toolbar-row">
                        <label className="style-control">
                            Padding size
                            <input type="range" min="0" max="120" value={styleSettings.paddingPx} onChange={(e) => setStyleSettings((prev) => ({ ...prev, paddingPx: Number(e.target.value) }))} />
                        </label>
                        <label className="style-control">
                            Padding color
                            <input type="color" value={styleSettings.paddingColor} onChange={(e) => setStyleSettings((prev) => ({ ...prev, paddingColor: e.target.value }))} />
                        </label>
                        <label className="style-control">
                            Outline width
                            <input type="range" min="0" max="40" value={styleSettings.outlineWidthPx} onChange={(e) => setStyleSettings((prev) => ({ ...prev, outlineWidthPx: Number(e.target.value) }))} />
                        </label>
                        <label className="style-control">
                            Outline color
                            <input type="color" value={styleSettings.outlineColor} onChange={(e) => setStyleSettings((prev) => ({ ...prev, outlineColor: e.target.value }))} />
                        </label>
                        <button className="primary" onClick={() => void handleApplyStyle()} disabled={!!busy}>Apply style</button>
                        {sticker.styledPng && <button onClick={() => void handleRemoveStyle()} disabled={!!busy}>Remove style</button>}
                        <button onClick={() => setMode('view')}>Close</button>
                    </div>
                )}
            </div>
        </div>
    )
}
