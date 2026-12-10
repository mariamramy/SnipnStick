import { useState, useEffect, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { folderService } from '../../services/folder'
import { stickerService } from '../../services/sticker'
import { type Folder, type Sticker } from '../../types'
import { downloadBlob, getImageSize, safeFileName } from '../../utils/image'
import StickerThumb from '../Canvas/StickerThumb'
import './FolderView.css'

export default function FolderView() {
    const [folder, setFolder] = useState<Folder | null | undefined>(undefined)
    const [stickers, setStickers] = useState<Sticker[]>([])
    const [isUploading, setIsUploading] = useState(false)
    const { folderId } = useParams()
    const fileInputRef = useRef<HTMLInputElement>(null)
    const navigate = useNavigate()

    const handleDownloadSticker = (sticker: Sticker, e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation()
        downloadBlob(stickerService.getFinalImage(sticker), `${safeFileName(sticker.name)}.png`)
    }

    const handleDeleteSticker = async (sticker: Sticker, e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation()
        const uses = await stickerService.countCanvasUses(sticker.id)
        const warning = uses > 0
            ? `"${sticker.name}" is used on ${uses} object/print sheet${uses === 1 ? '' : 's'}. Delete it and remove it from them?`
            : `Delete "${sticker.name}"?`
        if (!window.confirm(warning)) return
        await stickerService.deleteSticker(sticker.id)
        await loadData()
    }

    const loadData = async () => {
        if (!folderId) return
        const folderData = await folderService.getFolderById(folderId)
        const stickersData = await stickerService.getAllStickersbyFolder(folderId)
        setFolder(folderData ?? null)
        setStickers(stickersData)
    }

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? [])
        e.target.value = '' // so choosing the same file again still fires onChange
        if (!folderId || files.length === 0) return
        setIsUploading(true)
        try {
            for (const file of files) {
                const blob = new Blob([await file.arrayBuffer()], { type: file.type })
                const { width, height } = await getImageSize(blob)
                await stickerService.createSticker(file.name.replace(/\.[a-z0-9]+$/i, ''), folderId, blob, width, height)
            }
        } finally {
            setIsUploading(false)
            await loadData()
        }
    }

    useEffect(() => {
        loadData()
    }, [folderId]) // eslint-disable-line react-hooks/exhaustive-deps

    if (folder === undefined) return <div className="folder-view"><p>Loading...</p></div>
    if (folder === null) return <div className="folder-view"><p>Folder not found</p></div>

    return (
        <div className="folder-view">
            <div className="folder-view-header">
                <button onClick={() => navigate('/')}>← Library</button>
                <h1>{folder.name}</h1>
                <button onClick={() => fileInputRef.current?.click()} disabled={isUploading}>
                    {isUploading ? 'Adding...' : '+ Add stickers'}
                </button>
            </div>
            {stickers.length === 0 && (
                <p className="folder-empty">No stickers yet. Add photos or images, then tap one to remove its background and style it.</p>
            )}
            <div className="stickers">
                {stickers.map(sticker => (
                    <div key={sticker.id} className="sticker" onClick={() => navigate(`/sticker/${sticker.id}`)}>
                        <div className="sticker-card">
                            <StickerThumb sticker={sticker} />
                            <button
                                className="sticker-save-button"
                                title={`Save ${sticker.name}`}
                                onClick={(e) => handleDownloadSticker(sticker, e)}
                            >
                                💾
                            </button>
                            <button className="sticker-delete-button" title={`Delete ${sticker.name}`} onClick={(e) => void handleDeleteSticker(sticker, e)}>
                                ×
                            </button>
                        </div>
                        <p>{sticker.name}</p>
                    </div>
                ))}
            </div>
            <input
                type="file"
                ref={fileInputRef}
                style={{ display: 'none' }}
                accept="image/*"
                multiple
                onChange={handleFileSelect}
            />
        </div>
    )
}
