import { useState } from 'react'
import { folderService } from '../../services/folder'
import './CreateFolderButton.css'

interface CreateFolderButtonProps {
    onFolderCreated: () => void
}

export default function CreateFolderButton({ onFolderCreated }: CreateFolderButtonProps) {
    const [isOpen, setIsOpen] = useState(false) // tracks whether the input is showing
    const [name, setName] = useState('')

    const handleCreate = async () => {
        if (name.trim() === '') return // don't create empty folders
        await folderService.createFolder(name.trim())
        setName('') // reset the input field
        setIsOpen(false) // close the input field
        onFolderCreated() // notify parent to refresh the folder list
    }

    return (
        <div className="create-folder">
            {isOpen ? (
                <>
                    <input
                        type="text"
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') void handleCreate(); if (e.key === 'Escape') setIsOpen(false) }}
                        placeholder="Folder name"
                    />
                    <button onClick={() => void handleCreate()}>Create</button>
                    <button onClick={() => setIsOpen(false)}>Cancel</button>
                </>
            ) : (
                <button onClick={() => setIsOpen(true)}>+ New folder</button>
            )}
        </div>
    )
}
