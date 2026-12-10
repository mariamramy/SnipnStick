import { useState, type MouseEvent } from 'react'
import { type Folder, type Sticker } from '../../types'
import './FolderCard.css'
import { folderService, DEFAULT_FOLDER_ID } from '../../services/folder'
import StickerThumb from '../Canvas/StickerThumb'

interface FolderCardProps {
  folder: Folder,
  stickers: Sticker[],
  isFirst: boolean,
  isLast: boolean,
  onClick: (folderId: string) => void
  onChanged: () => void   // rename, reorder or delete happened: parent reloads
}

export default function FolderCard({ folder, stickers, isFirst, isLast, onClick, onChanged }: FolderCardProps) {
    const [isEditing, setIsEditing] = useState(false)
    const [newName, setNewName] = useState(folder.name)
    const [isConfirmingDelete, setIsConfirmingDelete] = useState(false)
    const isDefault = folder.id === DEFAULT_FOLDER_ID

    const handleEdit = () => {
        if (isDefault) return
        setNewName(folder.name)
        setIsEditing(true)
    }

    const handleCardClick = (e: MouseEvent<HTMLDivElement>) => {
        if (isEditing || isConfirmingDelete) return

        const target = e.target as HTMLElement
        if (target.closest('.folder-name') || target.closest('input') || target.closest('button')) {
            e.stopPropagation()
            return
        }

        onClick(folder.id)
    }

    const handleSave = async (e?: MouseEvent<HTMLButtonElement>) => {
        e?.stopPropagation()
        const trimmedName = newName.trim()

        if (!trimmedName || trimmedName === folder.name) {
            setNewName(folder.name)
            setIsEditing(false)
            return
        }

        await folderService.renameFolder(folder.id, trimmedName)
        setIsEditing(false)
        onChanged()
    }

    const handleMove = async (direction: -1 | 1) => {
        await folderService.moveFolder(folder.id, direction)
        onChanged()
    }

    // Empty folder: delete straight away. Otherwise ask what happens to the stickers.
    const handleDelete = async (mode: 'move' | 'delete') => {
        if (mode === 'move') await folderService.deleteFolderMoveStickers(folder.id)
        else await folderService.deleteFolder(folder.id)
        setIsConfirmingDelete(false)
        onChanged()
    }

    return (
        <div className="folder-card-wrapper" onClick={handleCardClick}>
            <div className="folder-visual">
                {stickers.slice(0, 3).map((sticker) => (
                    <StickerThumb key={sticker.id} sticker={sticker} className="folder-sticker-thumbnail" />
                ))}
            </div>
            <div className="folder-info">
                {isEditing ? (
                    <div className="folder-rename" onClick={(e) => e.stopPropagation()}>
                        <input
                            type="text"
                            autoFocus
                            value={newName}
                            onChange={(e) => setNewName(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    void handleSave()
                                }
                                if (e.key === 'Escape') {
                                    setNewName(folder.name)
                                    setIsEditing(false)
                                }
                            }}
                        />
                        <button onClick={(e) => void handleSave(e)}>Save</button>
                    </div>
                ) : (
                    // Double-click on a mouse; on iPad a double-tap does the same.
                    <span className="folder-name" onDoubleClick={(e) => { e.stopPropagation(); handleEdit() }}>
                    {folder.name}
                    </span>
                )}
                <div className="folder-sticker-count">
                    {stickers.length} sticker{stickers.length !== 1 ? 's' : ''}
                </div>
            </div>

            {isConfirmingDelete ? (
                <div className="folder-delete-confirm" onClick={(e) => e.stopPropagation()}>
                    <span>{stickers.length} sticker{stickers.length !== 1 ? 's' : ''} inside:</span>
                    <button onClick={() => void handleDelete('move')}>Move to Default</button>
                    <button className="danger" onClick={() => void handleDelete('delete')}>Delete them too</button>
                    <button onClick={() => setIsConfirmingDelete(false)}>Cancel</button>
                </div>
            ) : (
                <div className="folder-actions">
                    <button title="Move earlier" disabled={isFirst} onClick={() => void handleMove(-1)}>←</button>
                    {!isDefault && <button title="Rename" onClick={handleEdit}>✎</button>}
                    {!isDefault && (
                        <button title="Delete folder" onClick={() => stickers.length === 0 ? void handleDelete('delete') : setIsConfirmingDelete(true)}>🗑</button>
                    )}
                    <button title="Move later" disabled={isLast} onClick={() => void handleMove(1)}>→</button>
                </div>
            )}
        </div>
    )
}
