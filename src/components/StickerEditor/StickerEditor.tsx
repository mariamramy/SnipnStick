import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { stickerService } from '../../services/sticker'
import { folderService } from '../../services/folder'
import { type CropRegion, type Folder, type Sticker, type StyleSettings } from '../../types'
import { useObjectUrl } from '../../hooks/useObjectUrl'
import { useElementSize } from '../../hooks/useElementSize'
import { canvasToBlob, downloadBlob, loadImage, safeFileName } from '../../utils/image'
import EnhancementPanel from '../Enhancement/EnhancementPanel'
import ZoomPan from '../ZoomPan/ZoomPan'
import CropOverlay, { type CropTool } from '../Crop/CropOverlay'
import ToolIcon, { type IconName } from './ToolIcon'
import LayersWorkspace from '../Layers/LayersWorkspace'
import ColorField from './ColorField'
import MoreMenu from '../Menu/MoreMenu'
import { confirmAction, toast } from '../Feedback/feedback'
import { layerService } from '../../services/layers'
import './StickerEditor.css'

const DEFAULT_STYLE_SETTINGS: StyleSettings = {
    paddingPx: 0,
    paddingColor: '#ffffff',
    outlineColor: '#000000',
    outlineWidthPx: 0
}

type Mode = 'view' | 'crop' | 'brush' | 'enhance' | 'style' | 'layers'

const CROP_TOOLS: { id: CropTool, label: string, icon: IconName }[] = [
    { id: 'free', label: 'Freestyle', icon: 'lasso' },
    { id: 'rect', label: 'Rectangle', icon: 'rect' },
    { id: 'square', label: 'Square', icon: 'square' },
    { id: 'circle', label: 'Circle', icon: 'circle' },
    { id: 'oval', label: 'Oval', icon: 'oval' }
]

export default function StickerEditor() {
    const { stickerId } = useParams()
    const navigate = useNavigate()
    const location = useLocation()
    // Set when coming back from editing a layer: reopen the Layers panel on that layer.
    const returnLayerId = (location.state as { layersOpen?: string } | null)?.layersOpen ?? null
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
    const [stylePreview, setStylePreview] = useState<Blob | null>(null)
    const [cropTool, setCropTool] = useState<CropTool>('rect')
    const [cropRegion, setCropRegion] = useState<CropRegion | null>(null)
    const [isRenaming, setIsRenaming] = useState(false)
    const [nameDraft, setNameDraft] = useState('')
    const [imageSize, setImageSize] = useState<{ w: number, h: number } | null>(null)
    const [areaRef, area] = useElementSize()
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const restoreCanvasRef = useRef<HTMLCanvasElement | null>(null)
    const cursorRef = useRef<HTMLDivElement>(null)
    const isDrawing = useRef(false)
    const lastPoint = useRef<{ x: number, y: number, r: number } | null>(null)
    const activePointer = useRef<number | null>(null)
    const penSeen = useRef(false)
    const strokeSnapshot = useRef<ImageData | null>(null)
    // Brush undo/redo: whole-canvas snapshots, kept in memory while the brush is open.
    const brushUndo = useRef<ImageData[]>([])
    const brushRedo = useRef<ImageData[]>([])
    const [brushSteps, setBrushSteps] = useState({ undo: 0, redo: 0 })
    const brushLoaded = useRef<{ canvas: HTMLCanvasElement, blob: Blob } | null>(null)
    const zoomRef = useRef(1)

    // What the big preview shows depends on the tool: crop and brush work on the
    // clean cut-out; enhance shows its live preview; otherwise the finished sticker.
    const displayBlob = sticker
        ? mode === 'crop' || mode === 'brush' ? stickerService.getCutoutImage(sticker)
            : mode === 'enhance' && enhancePreview ? enhancePreview
            : mode === 'style' && stylePreview ? stylePreview
                : stickerService.getFinalImage(sticker)
        : null
    const displayUrl = useObjectUrl(displayBlob)

    useEffect(() => {
        async function load() {
            if (!stickerId) return
            let data = await stickerService.getStickerById(stickerId)
            setMode('view')
            setHistory([])
            // A layered sticker whose layers changed (e.g. one was just edited):
            // rebuild its combined image before showing it.
            if (data?.layers) {
                await layerService.cleanupOrphans(data)
                if (data.layersDirty) {
                    setSticker(data)
                    setBusy('Updating layers...')
                    try { data = await layerService.compose(data) } finally { setBusy(null) }
                }
            }
            setSticker(data ?? null)
            if (data?.layers && returnLayerId) setMode('layers')
            setStyleSettings(data?.styleSettings ?? DEFAULT_STYLE_SETTINGS)
            setFolders(await folderService.getAllFolders())
        }
        void load()
    }, [stickerId]) // eslint-disable-line react-hooks/exhaustive-deps -- only reload when the sticker changes

    // Natural pixel size of whatever is on screen, to fit it into the work area.
    useEffect(() => {
        if (!displayBlob) return
        let cancelled = false
        loadImage(displayBlob).then((img) => { if (!cancelled) setImageSize({ w: img.naturalWidth, h: img.naturalHeight }) })
        return () => { cancelled = true }
    }, [displayBlob])

    // Die-cut: live preview while the sliders/colors change (small copy, 150 ms after the last change).
    useEffect(() => {
        if (mode !== 'style' || !sticker) return
        let cancelled = false
        const timer = window.setTimeout(() => {
            stickerService.previewStyle(sticker, styleSettings)
                .then((blob) => { if (!cancelled) setStylePreview(blob) })
                .catch(() => { /* keep the last preview */ })
        }, 150)
        return () => { cancelled = true; window.clearTimeout(timer) }
    }, [mode, sticker, styleSettings])
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the preview when leaving the tool
    useEffect(() => { if (mode !== 'style') setStylePreview(null) }, [mode])

    // Fit the image into the work area: the space between the header and the
    // tools, whatever is left of the screen (it changes as tool panels open).
    // Small images are scaled UP to fill it (max 4×), so they are easy to work on.
    const fit = imageSize && area.width > 0 && area.height > 0
        ? Math.min((area.width - 24) / imageSize.w, (area.height - 24) / imageSize.h, 4)
        : 0
    const boxW = imageSize ? Math.round(imageSize.w * fit) : 0
    const boxH = imageSize ? Math.round(imageSize.h * fit) : 0

    // Brush canvas. Rule: the brush edits the CUT-OUT (bgRemovedPng), never the
    // styled or enhanced image. Those are rebuilt from the cut-out afterwards.
    const cutoutBlob = sticker ? stickerService.getCutoutImage(sticker) : null
    useEffect(() => {
        if (mode !== 'brush' || !sticker || !cutoutBlob || !canvasRef.current) return
        let cancelled = false
        const canvas = canvasRef.current
        // Already showing this cut-out (e.g. the iPad was rotated): keep the strokes.
        if (brushLoaded.current?.canvas === canvas && brushLoaded.current.blob === cutoutBlob) return
        async function draw() {
            // Restore paints from the original photo, with the same crop applied,
            // so it lines up pixel for pixel with the cut-out.
            const restoreSource = await stickerService.getCroppedOriginal(sticker!)
            const [top, original] = await Promise.all([loadImage(cutoutBlob!), loadImage(restoreSource)])
            if (cancelled) return
            const ctx = canvas.getContext('2d')
            if (!ctx) return
            canvas.width = top.naturalWidth
            canvas.height = top.naturalHeight

            const restoreCanvas = document.createElement('canvas')
            restoreCanvas.width = canvas.width
            restoreCanvas.height = canvas.height
            restoreCanvas.getContext('2d')?.drawImage(original, 0, 0, canvas.width, canvas.height)
            restoreCanvasRef.current = restoreCanvas

            ctx.clearRect(0, 0, canvas.width, canvas.height)
            ctx.drawImage(top, 0, 0)
            brushLoaded.current = { canvas, blob: cutoutBlob! }
            brushUndo.current = []
            brushRedo.current = []
            setBrushSteps({ undo: 0, redo: 0 })
        }
        void draw()
        return () => { cancelled = true }
    }, [mode, cutoutBlob, displayUrl, boxW > 0]) // eslint-disable-line react-hooks/exhaustive-deps

    const recordHistory = () => {
        if (!sticker) return
        setHistory((prev) => [...prev.slice(-19), { ...sticker }]) // keep the last 20 steps
    }

    // ── Brush cursor ──
    // A circle that follows the finger/mouse/Pencil, drawn at the real brush size.
    // Its fill gets stronger with opacity; red tint = erase, green tint = restore.
    // Moved by writing to its style directly (no React render per move).
    const placeCursor = (clientX: number, clientY: number) => {
        const canvas = canvasRef.current, cursor = cursorRef.current
        if (!canvas || !cursor || !canvas.width) return
        const r = canvas.getBoundingClientRect()
        const x = ((clientX - r.left) / r.width) * boxW
        const y = ((clientY - r.top) / r.height) * boxH
        cursor.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`
        cursor.style.opacity = '1'
    }
    const hideCursor = () => { if (cursorRef.current) cursorRef.current.style.opacity = '0' }
    // While a slider moves, show the circle in the middle so the change is visible.
    const previewCursor = () => {
        const cursor = cursorRef.current
        if (!cursor) return
        cursor.style.transform = `translate(${boxW / 2}px, ${boxH / 2}px) translate(-50%, -50%)`
        cursor.style.opacity = '1'
    }
    // In brush mode the box shows the cut-out at `fit` scale, so brush px × fit = box px.
    const cursorDiameter = brushSize * 2 * fit
    const tint = isErasing ? '239, 68, 68' : '34, 197, 94'

    // ── Brush (pointer events: mouse, finger and Apple Pencil) ──
    const toCanvasPoint = (e: { clientX: number, clientY: number }) => {
        const canvas = canvasRef.current!
        const rect = canvas.getBoundingClientRect()
        return {
            x: (e.clientX - rect.left) * (canvas.width / rect.width),
            y: (e.clientY - rect.top) * (canvas.height / rect.height)
        }
    }

    const dab = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
        if (isErasing) {
            ctx.globalAlpha = brushOpacity
            ctx.globalCompositeOperation = 'destination-out'
            ctx.beginPath()
            ctx.arc(x, y, r, 0, Math.PI * 2)
            ctx.fill()
        } else if (restoreCanvasRef.current) {
            ctx.save()
            ctx.beginPath()
            ctx.arc(x, y, r, 0, Math.PI * 2)
            ctx.clip()
            ctx.globalAlpha = brushOpacity
            ctx.drawImage(restoreCanvasRef.current, 0, 0)
            ctx.restore()
        }
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = 1
    }

    // Apple Pencil: pressing harder makes the brush bigger (30%–120% of the size slider).
    const radiusFor = (pointerType: string, pressure: number) =>
        pointerType === 'pen' && pressure > 0 ? Math.max(0.5, brushSize * (0.3 + 0.9 * pressure)) : brushSize

    const paint = (e: React.PointerEvent<HTMLCanvasElement>) => {
        placeCursor(e.clientX, e.clientY)
        if (!isDrawing.current || !canvasRef.current || e.pointerId !== activePointer.current) return
        const ctx = canvasRef.current.getContext('2d')
        if (!ctx) return
        // The Pencil reports up to 240 points a second, but the browser hands us one
        // event per screen frame. getCoalescedEvents gives the in-between points too.
        const native = e.nativeEvent
        const samples = typeof native.getCoalescedEvents === 'function' && native.getCoalescedEvents().length > 0
            ? native.getCoalescedEvents() : [native]
        for (const ev of samples) {
            const p = toCanvasPoint(ev)
            const r = radiusFor(e.pointerType, ev.pressure)
            // A fast stroke skips pixels between events, so fill the gap with dabs
            // spaced a quarter of the brush apart. Otherwise strokes look dotted.
            const from = lastPoint.current ?? { ...p, r }
            const dist = Math.hypot(p.x - from.x, p.y - from.y)
            const steps = Math.max(1, Math.ceil(dist / Math.max(1, Math.min(r, from.r) / 4)))
            for (let i = 1; i <= steps; i++) {
                const t = i / steps
                dab(ctx, from.x + (p.x - from.x) * t, from.y + (p.y - from.y) * t, from.r + (r - from.r) * t)
            }
            lastPoint.current = { ...p, r }
        }
    }

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (mode !== 'brush' || !sticker || !canvasRef.current) return
        if (e.pointerType === 'mouse' && e.button !== 0) return
        // Palm rejection: once the Pencil has been used, fingers don't paint
        // (a resting palm would leave marks). Fingers still pinch and pan.
        if (e.pointerType === 'pen') penSeen.current = true
        if (e.pointerType === 'touch' && penSeen.current) return
        if (isDrawing.current) return
        activePointer.current = e.pointerId
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* fine without capture */ }
        const canvas = canvasRef.current
        // Kept so a pinch that starts mid-stroke can put the canvas back exactly.
        strokeSnapshot.current = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height) ?? null
        isDrawing.current = true
        lastPoint.current = null
        paint(e)
    }

    // Rule: while the brush is open the CANVAS is the truth. Strokes are not
    // saved one by one (saving re-loaded the canvas and could wipe the next
    // stroke); Done saves the canvas once. Each stroke keeps a snapshot for Undo.
    const pushUndo = (snap: ImageData) => {
        // Big photos: fewer snapshots, so the iPad doesn't run out of memory (~300 MB max).
        const limit = Math.max(3, Math.min(30, Math.floor(300_000_000 / snap.data.length)))
        brushUndo.current = [...brushUndo.current.slice(-(limit - 1)), snap]
        brushRedo.current = []
        setBrushSteps({ undo: brushUndo.current.length, redo: 0 })
    }
    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (e.pointerType === 'touch' || e.pointerType === 'pen') hideCursor()
        if (!isDrawing.current || e.pointerId !== activePointer.current) return
        isDrawing.current = false
        activePointer.current = null
        lastPoint.current = null
        if (strokeSnapshot.current) pushUndo(strokeSnapshot.current)
        strokeSnapshot.current = null
    }
    const stepBrush = (from: React.MutableRefObject<ImageData[]>, to: React.MutableRefObject<ImageData[]>) => {
        const canvas = canvasRef.current, ctx = canvas?.getContext('2d')
        const snap = from.current[from.current.length - 1]
        if (!canvas || !ctx || !snap) return
        to.current = [...to.current, ctx.getImageData(0, 0, canvas.width, canvas.height)]
        from.current = from.current.slice(0, -1)
        ctx.putImageData(snap, 0, 0)
        setBrushSteps({ undo: brushUndo.current.length, redo: brushRedo.current.length })
    }
    const undoStroke = () => stepBrush(brushUndo, brushRedo)
    const redoStroke = () => stepBrush(brushRedo, brushUndo)

    // Second finger down = pinch zoom, not painting. Undo the stroke the first finger began.
    const cancelStroke = () => {
        hideCursor()
        if (!isDrawing.current) return
        isDrawing.current = false
        lastPoint.current = null
        const snap = strokeSnapshot.current
        if (snap && canvasRef.current) canvasRef.current.getContext('2d')?.putImageData(snap, 0, 0)
        strokeSnapshot.current = null
    }

    const startBrush = () => {
        if (!sticker) return
        brushLoaded.current = null
        setMode('brush')
    }

    const finishBrush = async () => {
        if (!sticker || !canvasRef.current) return
        if (brushUndo.current.length === 0) { setMode('view'); return } // nothing painted
        setBusy('Saving touch-up...')
        try {
            const blob = await canvasToBlob(canvasRef.current)
            recordHistory() // the whole touch-up is one step for the main Undo
            setSticker(await stickerService.saveCutout(sticker, blob))
        } finally {
            setBusy(null)
            setMode('view')
        }
    }

    // Nothing was saved yet, so cancelling just closes the brush.
    const cancelBrush = async () => {
        if (brushUndo.current.length > 0 && !await confirmAction({ title: 'Discard this touch-up?', message: 'Your brush strokes since opening Touch up will be lost.', confirmLabel: 'Discard', danger: true })) return
        setMode('view')
    }

    // ── Crop ──
    const openCrop = (tool: CropTool = cropTool) => {
        setCropTool(tool)
        setCropRegion(null)
        setMode('crop')
    }

    const handleApplyCrop = async () => {
        if (!sticker || !cropRegion) return
        recordHistory()
        setBusy('Cropping...')
        try {
            setSticker(await stickerService.cropSticker(sticker, cropRegion))
            setMode('view')
        } finally {
            setBusy(null)
        }
    }

    const handleRemoveCrop = async () => {
        if (!sticker) return
        if (sticker.bgRemovedRawPng && !await confirmAction({ title: 'Remove the crop?', message: 'This also undoes the background removal. You can run it again afterwards, or tap Undo.', confirmLabel: 'Remove crop' })) return
        recordHistory()
        setBusy('Removing crop...')
        try {
            setSticker(await stickerService.removeCrop(sticker))
            setMode('view')
        } finally {
            setBusy(null)
        }
    }

    // ── Pipeline actions ──
    const handleRemoveBg = async () => {
        if (!sticker) return
        recordHistory()
        setError('')
        setBusy('Loading background removal...')
        try {
            const { removeBackground } = await import('@imgly/background-removal')
            // Runs on the cropped original, so a crop made first is kept.
            const input = await stickerService.getCroppedOriginal(sticker)
            const result = await removeBackground(input, {
                progress: (key: string, current: number, total: number) => {
                    if (key.startsWith('fetch') && total > 0) setBusy(`Downloading AI model... ${Math.round((current / total) * 100)}%`)
                    else if (key.startsWith('compute')) setBusy('Removing background...')
                }
            })
            const blob = await stickerService.maskToCrop(sticker, new Blob([await result.arrayBuffer()], { type: 'image/png' }))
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
        toast(`Moved to ${folders.find((f) => f.id === folderId)?.name ?? "folder"}`)
    }

    const handleDuplicate = async () => {
        if (!sticker) return
        const copy = await stickerService.duplicateSticker(sticker.id)
        if (copy) navigate(`/sticker/${copy.id}`, { replace: true })
    }

    const handleDeleteSticker = async () => {
        if (!sticker) return
        const restore = await stickerService.deleteStickerUndoable(sticker.id)
        const id = sticker.id
        toast(`Deleted "${sticker.name}"`, { label: 'Undo', run: async () => { await restore(); navigate(`/sticker/${id}`) } })
        navigate(sticker.parentId ? `/sticker/${sticker.parentId}` : sticker.folderId ? `/folder/${sticker.folderId}` : '/')
    }

    if (sticker === undefined) return <p className="sticker-editor-message">Loading...</p>
    if (sticker === null) return <p className="sticker-editor-message">Sticker not found.</p>

    const isLayer = !!sticker.parentId
    const isLayered = !!sticker.layers
    const backTo = isLayer ? `/sticker/${sticker.parentId}` : sticker.folderId ? `/folder/${sticker.folderId}` : '/'

    const openLayers = async () => {
        if (!sticker.layers) {
            recordHistory()
            setSticker(await layerService.convertToLayers(sticker))
        }
        setMode('layers')
    }

    // Leaving the layers view: rebuild the combined image (and its padding) once.
    // Back button. From a layer: return to its sticker with the Layers panel open,
    // replacing this page in history so the iPad's swipe-back doesn't bounce
    // between the two. From the Layers panel: combine the layers first.
    const handleBack = async () => {
        if (isLayer) {
            navigate(backTo, { replace: true, state: { layersOpen: sticker.id } })
            return
        }
        if (mode === 'layers') {
            setBusy('Combining layers...')
            try { await layerService.compose(sticker) } finally { setBusy(null) }
        }
        navigate(backTo)
    }

    const finishLayers = async () => {
        setBusy('Combining layers...')
        try {
            setSticker(await layerService.compose(sticker))
        } finally {
            setBusy(null)
            setMode('view')
        }
    }
    const switchTool = (next: Mode) => {
        if (mode === 'brush' && next !== 'brush') return // finish or cancel the brush first
        if (mode === 'layers' && next !== 'layers') return // press Done in the layers panel first
        if (next === 'layers') void openLayers()
        else if (next === 'brush') startBrush()
        else if (next === 'crop') openCrop()
        else setMode(mode === next ? 'view' : next)
    }

    // A layered sticker's photo tools (background, crop, touch-up) live on each
    // layer ("Edit layer"); the sticker itself gets layers, enhance and die-cut.
    // A layer can't have layers of its own.
    const tools: { id: Mode | 'removebg' | 'undo', label: string, icon: IconName, done?: boolean }[] = [
        { id: 'undo', label: 'Undo', icon: 'undo' },
        ...(!isLayered ? [
            { id: 'removebg' as const, label: sticker.bgRemovedRawPng ? 'Redo BG' : 'Remove BG', icon: 'magic' as const, done: !!sticker.bgRemovedRawPng },
            { id: 'crop' as const, label: 'Crop', icon: 'crop' as const, done: !!sticker.crop },
            { id: 'brush' as const, label: 'Touch up', icon: 'brush' as const }
        ] : []),
        ...(!isLayer ? [{ id: 'layers' as const, label: isLayered ? `Layers (${sticker.layers!.length})` : 'Layers', icon: 'layers' as const, done: isLayered }] : []),
        { id: 'enhance', label: 'Enhance', icon: 'sparkle', done: !!sticker.enhancedPng },
        { id: 'style', label: 'Die-cut', icon: 'diecut', done: !!sticker.styledPng }
    ]

    return (
        <div className="sticker-editor">
            <div className="sticker-editor-header">
                <button onClick={() => void handleBack()} disabled={!!busy}>{isLayer ? '← Back to sticker' : '← Back'}</button>
                {isLayer && <span className="layer-badge">Layer</span>}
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
                    <button onClick={() => downloadBlob(stickerService.getFinalImage(sticker), `${safeFileName(sticker.name)}.png`)}>Save PNG</button>
                    <MoreMenu label="More actions" items={[
                        { label: 'Rename', onSelect: () => { setNameDraft(sticker.name); setIsRenaming(true) } },
                        { label: 'Duplicate', onSelect: () => void handleDuplicate(), hidden: isLayer },
                        { label: 'Move to folder', heading: true, hidden: isLayer },
                        ...folders.map((f) => ({ label: f.name, checked: f.id === sticker.folderId, hidden: isLayer, onSelect: () => void handleMove(f.id) })),
                        { label: isLayer ? 'Delete layer' : 'Delete sticker', danger: true, onSelect: () => void handleDeleteSticker() }
                    ]} />
                </div>
            </div>

            <div className="sticker-editor-canvas" ref={areaRef}>
                {mode === 'layers' && sticker.layers && (
                    <LayersWorkspace
                        sticker={sticker}
                        onChange={setSticker}
                        onBeforeChange={recordHistory}
                        initialSelectedStickerId={returnLayerId}
                        onEditLayer={(id) => navigate(`/sticker/${id}`, { replace: true })}
                        onDone={() => void finishLayers()}
                        busy={!!busy}
                        setBusy={setBusy}
                    />
                )}
                {mode !== 'layers' && boxW > 0 && displayUrl && (
                    <ZoomPan width={boxW} height={boxH} areaWidth={area.width} areaHeight={area.height}
                        scaleRef={zoomRef} onGestureStart={cancelStroke} className="editor-zoom"
                        doubleTapZoom={mode !== 'brush' && mode !== 'crop'}
                        onTwoFingerTap={() => { if (mode === 'brush') undoStroke(); else if (mode !== 'crop' && history.length > 0 && !busy) void handleUndo() }}>
                        <div className="editor-image-box checker" style={{ width: boxW, height: boxH }}>
                            {mode === 'brush' ? (
                                <>
                                    <canvas
                                        ref={canvasRef}
                                        onPointerDown={handlePointerDown}
                                        onPointerMove={paint}
                                        onPointerUp={handlePointerUp}
                                        onPointerCancel={handlePointerUp}
                                        onPointerLeave={() => { if (!isDrawing.current) hideCursor() }}
                                        className="sticker-editor-canvas-surface"
                                    />
                                    <div
                                        ref={cursorRef}
                                        className={`brush-cursor ${isErasing ? 'erase' : 'restore'}`}
                                        style={{
                                            width: cursorDiameter,
                                            height: cursorDiameter,
                                            background: `rgba(${tint}, ${0.08 + brushOpacity * 0.4})`,
                                            borderColor: `rgba(${tint}, ${0.5 + brushOpacity * 0.5})`,
                                            borderWidth: 1 + brushOpacity * 1.5
                                        }}
                                    />
                                </>
                            ) : (
                                <img src={displayUrl} alt={sticker.name} draggable={false} />
                            )}
                            {mode === 'crop' && imageSize && (
                                <CropOverlay key={cropTool} tool={cropTool} imageWidth={imageSize.w} imageHeight={imageSize.h} onChange={setCropRegion} />
                            )}
                        </div>
                    </ZoomPan>
                )}
            </div>

            <div className="sticker-editor-toolbar">
                {busy && <p className="sticker-editor-status">{busy}</p>}
                {error && <p className="sticker-editor-error">{error}</p>}

                {mode === 'crop' && (
                    <div className="tool-panel">
                        <div className="shape-picker">
                            {CROP_TOOLS.map((t) => (
                                <button key={t.id} className={`shape-option ${cropTool === t.id ? 'active' : ''}`} onClick={() => openCrop(t.id)}>
                                    <ToolIcon name={t.icon} />
                                    <span>{t.label}</span>
                                </button>
                            ))}
                        </div>
                        <p className="tool-hint">
                            {cropTool === 'free' ? 'Draw around what you want to keep.' : 'Drag to move, handles to resize.'}
                        </p>
                        <div className="tool-actions">
                            {sticker.crop && <button onClick={() => void handleRemoveCrop()} disabled={!!busy}>Remove crop</button>}
                            <button onClick={() => setMode('view')}>Cancel</button>
                            <button className="primary" onClick={() => void handleApplyCrop()} disabled={!cropRegion || !!busy}>Apply crop</button>
                        </div>
                    </div>
                )}

                {mode === 'brush' && (
                    <div className="tool-panel">
                        <div className="toolbar-row">
                            <div className="segmented">
                                <button className={isErasing ? 'active' : ''} onClick={() => setIsErasing(true)}>Erase</button>
                                <button className={isErasing ? '' : 'active'} onClick={() => setIsErasing(false)}>Restore</button>
                            </div>
                            <label>Size {brushSize}px
                                <input type="range" min="1" max="150" value={brushSize}
                                    onChange={(e) => { setBrushSize(Number(e.target.value)); previewCursor() }}
                                    onPointerUp={hideCursor} />
                            </label>
                            <label>Opacity {Math.round(brushOpacity * 100)}%
                                <input type="range" min="5" max="100" step="1" value={Math.round(brushOpacity * 100)}
                                    onChange={(e) => { setBrushOpacity(Number(e.target.value) / 100); previewCursor() }}
                                    onPointerUp={hideCursor} />
                            </label>
                        </div>
                        <div className="tool-actions">
                            <button className="icon-text" onClick={undoStroke} disabled={brushSteps.undo === 0}><ToolIcon name="undo" /> Undo</button>
                            <button className="icon-text" onClick={redoStroke} disabled={brushSteps.redo === 0}><ToolIcon name="redo" /> Redo</button>
                            <button onClick={() => void cancelBrush()}>Cancel</button>
                            <button className="primary" onClick={() => void finishBrush()} disabled={!!busy}>Done</button>
                        </div>
                    </div>
                )}

                {mode === 'enhance' && (
                    <div className="tool-panel">
                        <EnhancementPanel
                            sticker={sticker}
                            onPreview={setEnhancePreview}
                            onBeforeChange={recordHistory}
                            onSaved={setSticker}
                            onClose={() => setMode('view')}
                        />
                    </div>
                )}

                {mode === 'style' && (
                    <div className="tool-panel">
                        <div className="toolbar-row">
                            <label className="style-control">
                                Padding size {styleSettings.paddingPx}px
                                <input type="range" min="0" max="120" value={styleSettings.paddingPx} onChange={(e) => setStyleSettings((prev) => ({ ...prev, paddingPx: Number(e.target.value) }))} />
                            </label>

                            <label className="style-control">
                                Outline width {styleSettings.outlineWidthPx}px
                                <input type="range" min="0" max="40" value={styleSettings.outlineWidthPx} onChange={(e) => setStyleSettings((prev) => ({ ...prev, outlineWidthPx: Number(e.target.value) }))} />
                            </label>
                        </div>
                        <div className="toolbar-row">
                            <ColorField label="Padding color" value={styleSettings.paddingColor} onChange={(c) => setStyleSettings((prev) => ({ ...prev, paddingColor: c }))} />
                            <ColorField label="Outline color" value={styleSettings.outlineColor} onChange={(c) => setStyleSettings((prev) => ({ ...prev, outlineColor: c }))} />
                        </div>
                        <div className="tool-actions">
                            {sticker.styledPng && <button onClick={() => void handleRemoveStyle()} disabled={!!busy}>Remove style</button>}
                            <button onClick={() => setMode('view')}>Close</button>
                            <button className="primary" onClick={() => void handleApplyStyle()} disabled={!!busy}>Apply style</button>
                        </div>
                    </div>
                )}

                <div className="tool-dock" role="toolbar" aria-label="Sticker tools">
                    {tools.map((t) => {
                        const active = mode === t.id
                        const disabled = !!busy
                            || (t.id === 'undo' && history.length === 0)
                            || (mode === 'brush' && t.id !== 'brush')
                            || (mode === 'layers' && t.id !== 'layers' && t.id !== 'undo')
                        return (
                            <button
                                key={t.id}
                                className={`dock-button ${active ? 'active' : ''}`}
                                disabled={disabled}
                                onClick={() => {
                                    if (t.id === 'undo') void handleUndo()
                                    else if (t.id === 'removebg') void handleRemoveBg()
                                    else switchTool(t.id)
                                }}
                            >
                                <ToolIcon name={t.icon} />
                                <span>{t.label}</span>
                                {t.done && <i className="dock-done" aria-label="applied" />}
                            </button>
                        )
                    })}
                </div>
            </div>
        </div>
    )
}
