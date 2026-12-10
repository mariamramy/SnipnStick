import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { folderService } from '../../services/folder'
import { stickerService } from '../../services/sticker'
import { type Folder, type Sticker } from '../../types'
import FolderCard from '../Folder/FolderCard'
import CreateFolderButton from '../CreateFolderButton/CreateFolderButton'
import './HomePage.css'

export default function HomePage() {
    const [folders, setFolders] = useState<Folder[]>([])
    const [stickers, setStickers] = useState<Sticker[]>([])
    const navigate = useNavigate()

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
                <CreateFolderButton onFolderCreated={loadData} />
            </div>
            <div className="folder-grid">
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
            </div>
        </div>
    )
}
