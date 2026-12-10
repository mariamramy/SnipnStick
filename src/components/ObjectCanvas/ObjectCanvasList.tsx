import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { type ObjectCanvas } from '../../types'
import { objectCanvasService, objectRealHeightCm } from '../../services/objectCanvas'
import { useObjectUrl } from '../../hooks/useObjectUrl'
import '../Canvas/Canvas.css'

function ObjectCard({ canvas, onOpen }: { canvas: ObjectCanvas, onOpen: () => void }) {
    const url = useObjectUrl(canvas.photo)
    return (
        <div className="canvas-card" onClick={onOpen}>
            {url && <img src={url} alt={canvas.name} />}
            <span className="canvas-card-title">{canvas.name}</span>
            <span className="muted small">
                {canvas.realWidthCm.toFixed(1)} × {objectRealHeightCm(canvas).toFixed(1)} cm · {canvas.placements.length} sticker{canvas.placements.length === 1 ? '' : 's'}
            </span>
        </div>
    )
}

export default function ObjectCanvasList() {
    const [canvases, setCanvases] = useState<ObjectCanvas[]>([])
    const [isCreating, setIsCreating] = useState(false)
    const [name, setName] = useState('')
    const [widthCm, setWidthCm] = useState('')
    const [photo, setPhoto] = useState<File | null>(null)
    const [error, setError] = useState('')
    const fileRef = useRef<HTMLInputElement>(null)
    const navigate = useNavigate()

    useEffect(() => {
        objectCanvasService.getObjectCanvases().then(setCanvases)
    }, [])

    const handleCreate = async () => {
        const width = Number(widthCm)
        if (!name.trim()) return setError('Give the object a name.')
        if (!photo) return setError('Choose a photo of the object.')
        if (!(width > 0)) return setError('Enter the real width in cm.')
        const created = await objectCanvasService.createObjectCanvas(name.trim(), photo, width)
        navigate(`/objects/${created.id}`)
    }

    return (
        <div className="page">
            <h1>Objects</h1>
            <p className="muted">Put stickers on a photo of a real thing (laptop lid, bottle, phone case) at their real size.</p>
            {isCreating ? (
                <div className="form-panel">
                    <label className="field">Name
                        <input type="text" value={name} placeholder="Laptop lid" onChange={(e) => setName(e.target.value)} />
                    </label>
                    <label className="field">Real width (cm)
                        <input type="number" min="0.1" step="0.1" value={widthCm} onChange={(e) => setWidthCm(e.target.value)} />
                    </label>
                    <div className="field">Photo
                        <button onClick={() => fileRef.current?.click()}>{photo ? photo.name : 'Choose photo'}</button>
                        <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
                    </div>
                    <button onClick={() => void handleCreate()}>Create</button>
                    <button onClick={() => setIsCreating(false)}>Cancel</button>
                    <p className="muted small" style={{ flexBasis: '100%' }}>
                        For accurate sizes, photograph the object flat and head-on, and crop the photo to its edges.
                        The width you enter is the width of the whole photo.
                    </p>
                    {error && <p className="error small" style={{ flexBasis: '100%' }}>{error}</p>}
                </div>
            ) : (
                <div className="row" style={{ marginTop: 16 }}>
                    <button onClick={() => setIsCreating(true)}>+ New object</button>
                </div>
            )}
            <div className="card-grid">
                {canvases.map((c) => <ObjectCard key={c.id} canvas={c} onOpen={() => navigate(`/objects/${c.id}`)} />)}
            </div>
        </div>
    )
}
