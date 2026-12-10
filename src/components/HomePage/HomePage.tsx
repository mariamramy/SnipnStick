import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { folderService } from '../../services/folder'
import { stickerService } from '../../services/sticker'
import { type Folder, type Sticker } from '../../types'
import FolderCard from '../Folder/FolderCard'
import CreateFolderButton from '../CreateFolderButton/CreateFolderButton'
import MoreMenu from '../Menu/MoreMenu'
import StickerThumb from '../Canvas/StickerThumb'
import { backupService } from '../../services/backup'
import { downloadBlob } from '../../utils/image'
import { confirmAction, toast } from '../Feedback/feedback'
import './HomePage.css'

export default function HomePage() {
    const [folders, setFolders] = useState<Folder[]>([])
    const [stickers, setStickers] = useState<Sticker[]>([])
    const navigate = useNavigate()
    const [query, setQuery] = useState('')
    const restoreRef = useRef<HTMLInputElement>(null)
    const [busy, setBusy] = useState<string | null>(null)

    // Search: every word must appear in the sticker's name, a tag, or its folder's name.
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const results = words.length === 0 ? [] : stickers.filter((s) => {
        const folderName = folders.find((f) => f.id === s.folderId)?.name ?? ''
        const text = [s.name, ...s.tags, folderName].join(' ').toLowerCase()
        return words.every((w) => text.includes(w))
    })

    const handleBackup = async () => {
        setBusy('Preparing backup...')
        try {
            const { blob, stickers: n } = await backupService.exportLibrary()
            const date = new Date().toISOString().slice(0, 10)
            downloadBlob(blob, `SnipNStick-backup-${date}.json`)
            toast(`Backup of ${n} sticker${n === 1 ? '' : 's'} saved`)
        } finally {
            setBusy(null)
        }
    }

    const handleRestore = async (file: File) => {
        const ok = await confirmAction({ title: 'Restore this backup?', message: 'Its folders and stickers are added to this library. Nothing here is deleted.', confirmLabel: 'Restore' })
        if (!ok) return
        setBusy('Restoring...')
        try {
            const r = await backupService.importLibrary(file)
            await loadData()
            toast(`Restored ${r.stickers} sticker${r.stickers === 1 ? '' : 's'} in ${r.folders} folder${r.folders === 1 ? '' : 's'}`)
        } catch (err) {
            toast(err instanceof Error ? err.message : 'Restore failed')
        } finally {
            setBusy(null)
        }
    }

    const loadData = async () => {
        await folderService.initializeDefaultFolder()
        const allFolders = await folderService.getAllFolders()
        const allStickers = await stickerService.getAllStickers()
        setFolders(allFolders)
        setStickers(allStickers)
    }

    useEffect(() => {
        // Run after the effect returns, so no state is set synchronously inside it
        // (the react-hooks/set-state-in-effect lint rule).
        void Promise.resolve().then(loadData)
    }, [])

    return (
        <div className="home-page">
            <div className="home-header">
                <h1>Library</h1>
                <div className="home-actions">
                    <CreateFolderButton onFolderCreated={loadData} />
                    <MoreMenu label="Library options" items={[
                        { label: 'Back up library', onSelect: () => void handleBackup() },
                        { label: 'Restore from backup', onSelect: () => restoreRef.current?.click() }
                    ]} />
                </div>
                <input ref={restoreRef} type="file" accept="application/json,.json" style={{ display: 'none' }}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleRestore(f) }} />
            </div>
            <input className="library-search" type="search" placeholder="Search stickers" value={query}
                onChange={(e) => setQuery(e.target.value)} aria-label="Search stickers" />
            {busy && <p className="home-busy">{busy}</p>}
            {words.length > 0 ? (
                results.length === 0 ? <p className="home-empty">No stickers match "{query.trim()}".</p> : (
                    <div className="search-results">
                        {results.map((s) => (
                            <button key={s.id} className="search-result" onClick={() => navigate(`/sticker/${s.id}`)}>
                                <StickerThumb sticker={s} />
                                <span>{s.name}</span>
                            </button>
                        ))}
                    </div>
                )
            ) : <div className="folder-grid">
                {folders.map((folder, index) => (
                    <FolderCard
                        key={folder.id}
                        folder={folder}
                        stickers={stickers.filter(s => s.folderId === folder.id)}
                        isFirst={index === 0}
                        isLast={index === folders.length - 1}
                        onClick={(id) => {
                            navigate(`/folder/${id}`)
                        }}
                        onChanged={loadData}
                    />
                ))}
            </div>}
        </div>
    )
}
