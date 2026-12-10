import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { type PrintCanvas } from '../../types'
import { printCanvasService, SHEET_PRESETS } from '../../services/printCanvas'
import '../Canvas/Canvas.css'

export default function PrintCanvasList() {
    const [sheets, setSheets] = useState<PrintCanvas[]>([])
    const [isCreating, setIsCreating] = useState(false)
    const [name, setName] = useState('')
    const [preset, setPreset] = useState('A4')
    const [widthCm, setWidthCm] = useState('21')
    const [heightCm, setHeightCm] = useState('29.7')
    const [dpi, setDpi] = useState('300')
    const [marginMm, setMarginMm] = useState('5')
    const [spacingMm, setSpacingMm] = useState('2')
    const [error, setError] = useState('')
    const navigate = useNavigate()

    useEffect(() => {
        printCanvasService.getPrintCanvases().then(setSheets)
    }, [])

    const choosePreset = (value: string) => {
        setPreset(value)
        const p = SHEET_PRESETS.find((s) => s.name === value)
        if (p) { setWidthCm(String(p.widthCm)); setHeightCm(String(p.heightCm)) }
    }

    const handleCreate = async () => {
        const w = Number(widthCm), h = Number(heightCm), d = Number(dpi), m = Number(marginMm), s = Number(spacingMm)
        if (!(w > 0 && h > 0)) return setError('Enter the sheet size.')
        if (!(d >= 72 && d <= 1200)) return setError('DPI should be between 72 and 1200.')
        if (m < 0 || s < 0 || m * 2 >= Math.min(w, h) * 10) return setError('Check the margin and spacing.')
        const created = await printCanvasService.createPrintCanvas({
            name: name.trim() || `${preset === 'Custom' ? `${w}×${h} cm` : preset} sheet`,
            widthCm: w, heightCm: h, dpi: d, marginMm: m, spacingMm: s
        })
        navigate(`/print/${created.id}`)
    }

    return (
        <div className="page">
            <h1>Print sheets</h1>
            <p className="muted">Lay stickers out on a sheet at their real size, then export for printing or cutting.</p>
            {isCreating ? (
                <div className="form-panel">
                    <label className="field">Name
                        <input type="text" value={name} placeholder="Sheet name" onChange={(e) => setName(e.target.value)} />
                    </label>
                    <label className="field">Paper
                        <select value={preset} onChange={(e) => choosePreset(e.target.value)}>
                            {SHEET_PRESETS.map((p) => <option key={p.name} value={p.name}>{p.name} ({p.widthCm} × {p.heightCm} cm)</option>)}
                            <option value="Custom">Custom</option>
                        </select>
                    </label>
                    <label className="field">Width (cm)
                        <input type="number" step="0.1" value={widthCm} onChange={(e) => { setWidthCm(e.target.value); setPreset('Custom') }} />
                    </label>
                    <label className="field">Height (cm)
                        <input type="number" step="0.1" value={heightCm} onChange={(e) => { setHeightCm(e.target.value); setPreset('Custom') }} />
                    </label>
                    <label className="field">DPI
                        <input type="number" value={dpi} onChange={(e) => setDpi(e.target.value)} />
                    </label>
                    <label className="field">Margin (mm)
                        <input type="number" step="0.5" value={marginMm} onChange={(e) => setMarginMm(e.target.value)} />
                    </label>
                    <label className="field">Spacing (mm)
                        <input type="number" step="0.5" value={spacingMm} onChange={(e) => setSpacingMm(e.target.value)} />
                    </label>
                    <button onClick={() => void handleCreate()}>Create</button>
                    <button onClick={() => setIsCreating(false)}>Cancel</button>
                    {error && <p className="error small" style={{ flexBasis: '100%' }}>{error}</p>}
                </div>
            ) : (
                <div className="row" style={{ marginTop: 16 }}>
                    <button onClick={() => setIsCreating(true)}>+ New sheet</button>
                </div>
            )}
            <div className="card-grid">
                {sheets.map((s) => {
                    const scale = 110 / Math.max(s.widthCm, s.heightCm)
                    return (
                        <div key={s.id} className="canvas-card" onClick={() => navigate(`/print/${s.id}`)}>
                            <div className="sheet-thumb"><div style={{ width: s.widthCm * scale, height: s.heightCm * scale }} /></div>
                            <span className="canvas-card-title">{s.name}</span>
                            <span className="muted small">{s.widthCm} × {s.heightCm} cm · {s.dpi} dpi · {s.placements.length} sticker{s.placements.length === 1 ? '' : 's'}</span>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
