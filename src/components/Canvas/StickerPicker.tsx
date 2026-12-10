import { useEffect, useState } from 'react'
import { type Folder, type Sticker } from '../../types'
import { folderService } from '../../services/folder'
import { stickerService } from '../../services/sticker'
import StickerThumb from './StickerThumb'
import './Canvas.css'

interface StickerPickerProps {
    onPick: (sticker: Sticker) => void
    selectedId?: string | null
}

// A small library browser for the canvas side panels: choose a folder, tap a sticker.
export default function StickerPicker({ onPick, selectedId }: StickerPickerProps) {
    const [folders, setFolders] = useState<Folder[]>([])
    const [folderId, setFolderId] = useState<string>('')
    const [stickers, setStickers] = useState<Sticker[]>([])
    const [query, setQuery] = useState('')

    useEffect(() => {
        async function load() {
            await folderService.initializeDefaultFolder()
            const all = await folderService.getAllFolders()
            setFolders(all)
            setFolderId((current) => current || all[0]?.id || '')
        }
        void load()
    }, [])

    useEffect(() => {
        if (!folderId) return
        let cancelled = false
        const load = folderId === '__all'
            ? stickerService.getAllStickers()
            : stickerService.getAllStickersbyFolder(folderId)
        load.then((s) => { if (!cancelled) setStickers(s) })
        return () => { cancelled = true }
    }, [folderId])

    const q = query.trim().toLowerCase()
    const visible = q ? stickers.filter((s) => s.name.toLowerCase().includes(q) || s.tags.some((t) => t.toLowerCase().includes(q))) : stickers

    return (
        <div className="sticker-picker">
            <div className="sticker-picker-controls">
                <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
                    <option value="__all">All stickers</option>
                    {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
                <input type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {visible.length === 0 ? (
                <p className="muted small">No stickers here yet. Add some in the Library.</p>
            ) : (
                <div className="sticker-picker-grid">
                    {visible.map((s) => (
                        <button
                            key={s.id}
                            className={`sticker-picker-item ${selectedId === s.id ? 'selected' : ''}`}
                            onClick={() => onPick(s)}
                            title={s.name}
                        >
                            <StickerThumb sticker={s} />
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}
