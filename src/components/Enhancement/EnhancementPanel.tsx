import { useEffect, useState } from 'react'
import { type EnhancementSettings, type Sticker } from '../../types'
import { DEFAULT_ENHANCEMENT, enhanceImage, safeUpscaleFactor } from '../../services/enhancement'
import { stickerService } from '../../services/sticker'
import { getImageSize } from '../../utils/image'
import './EnhancementPanel.css'

interface EnhancementPanelProps {
    sticker: Sticker
    onPreview: (blob: Blob | null) => void      // live preview shown in the editor
    onSaved: (updated: Sticker) => void
    onBeforeChange: () => void                  // lets the editor record undo history
    onClose: () => void
}

const SLIDERS: { key: keyof Omit<EnhancementSettings, 'upscaleFactor'>, label: string, min: number, max: number }[] = [
    { key: 'denoiseIntensity', label: 'Denoise', min: 0, max: 100 },
    { key: 'sharpness', label: 'Sharpness', min: 0, max: 100 },
    { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
    { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
    { key: 'saturation', label: 'Saturation', min: -100, max: 100 }
]

export default function EnhancementPanel({ sticker, onPreview, onSaved, onBeforeChange, onClose }: EnhancementPanelProps) {
    const [settings, setSettings] = useState<EnhancementSettings>(sticker.enhancementSettings ?? DEFAULT_ENHANCEMENT)
    const [isSaving, setIsSaving] = useState(false)
    const [cutoutSize, setCutoutSize] = useState<{ width: number, height: number } | null>(null)
    const cutout = stickerService.getCutoutImage(sticker)

    useEffect(() => {
        getImageSize(cutout).then(setCutoutSize)
    }, [cutout])

    // Live preview: re-run the filters (without upscaling, which only changes size)
    // a moment after the user stops moving a slider. The timeout is the debounce.
    useEffect(() => {
        let cancelled = false
        const timer = setTimeout(async () => {
            const blob = await enhanceImage(cutout, { ...settings, upscaleFactor: 1 })
            if (!cancelled) onPreview(blob)
        }, 250)
        return () => { cancelled = true; clearTimeout(timer) }
    }, [settings, cutout]) // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => () => onPreview(null), []) // eslint-disable-line react-hooks/exhaustive-deps

    const set = (patch: Partial<EnhancementSettings>) => setSettings((prev) => ({ ...prev, ...patch }))

    const handleSave = async () => {
        onBeforeChange()
        setIsSaving(true)
        try {
            onSaved(await stickerService.saveEnhancement(sticker, settings))
            onClose()
        } finally {
            setIsSaving(false)
        }
    }

    const handleRevert = async () => {
        onBeforeChange()
        setIsSaving(true)
        try {
            onSaved(await stickerService.revertEnhancement(sticker))
            onClose()
        } finally {
            setIsSaving(false)
        }
    }

    const safeFactor = cutoutSize ? safeUpscaleFactor(cutoutSize.width, cutoutSize.height, settings.upscaleFactor) : settings.upscaleFactor

    return (
        <div className="enhancement-panel">
            <h3>Enhance</h3>
            {SLIDERS.map(({ key, label, min, max }) => (
                <label key={key} className="enhancement-row">
                    <span>{label} <b>{settings[key]}</b></span>
                    <input type="range" min={min} max={max} value={settings[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} />
                    <button className="reset-mini" onClick={(e) => { e.preventDefault(); set({ [key]: DEFAULT_ENHANCEMENT[key] }) }}>Reset</button>
                </label>
            ))}
            <div className="enhancement-row">
                <span>Upscale</span>
                <div className="segmented">
                    {([1, 2, 4] as const).map((f) => (
                        <button key={f} className={settings.upscaleFactor === f ? 'active' : ''} onClick={() => set({ upscaleFactor: f })}>{f === 1 ? 'Off' : `${f}×`}</button>
                    ))}
                </div>
            </div>
            {cutoutSize && settings.upscaleFactor > 1 && (
                <p className="hint">
                    {cutoutSize.width} × {cutoutSize.height}px → {Math.round(cutoutSize.width * safeFactor * Math.min(1, 2000 / Math.max(cutoutSize.width, cutoutSize.height)))} px wide.
                    {safeFactor < settings.upscaleFactor && ' Limited to keep the image within what iPad Safari can handle.'}
                </p>
            )}
            <p className="hint">Preview shows color and detail changes. Upscaling is applied when you save.</p>
            <div className="enhancement-actions">
                <button onClick={() => setSettings(DEFAULT_ENHANCEMENT)}>Reset all</button>
                {sticker.enhancedPng && <button onClick={() => void handleRevert()} disabled={isSaving}>Undo enhancement</button>}
                <button onClick={onClose}>Cancel</button>
                <button className="primary" onClick={() => void handleSave()} disabled={isSaving}>{isSaving ? 'Saving...' : 'Save'}</button>
            </div>
        </div>
    )
}
