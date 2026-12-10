import { v4 as uuidv4 } from 'uuid'
import { type Folder } from '../types'
import { db } from '../db/database'
import { stickerService } from './sticker'

// Services — this is where the actual logic lives. "Create a new folder" 
// — generate a UUID, build the object, save it to the database. "Delete a sticker" 
// — find it, remove it. This is where UUID finally appears because this is where we actually do things.

export const DEFAULT_FOLDER_ID = 'default-folder'

export const folderService = {
    async initializeDefaultFolder(): Promise<void> {
        const defaultFolder = await db.folders.get(DEFAULT_FOLDER_ID)
        if (!defaultFolder) {
            await db.folders.add({  // we dont call create folder bc it will generate its own uuid, but we want to use the default folder id
                id: DEFAULT_FOLDER_ID,
                name: 'Default',
                order: 0,
                createdAt: Date.now()
            })
        }
    },
    async getAllFolders(): Promise<Folder[]> {
        // Sorted by the user's chosen order, so reordering sticks after a reload.
        return await db.folders.orderBy('order').toArray()
    },
    async getFolderById(id: string): Promise<Folder | undefined> {
        return await db.folders.get(id)
    },
    async createFolder(name: string): Promise<Folder> {
        const folder: Folder = {
            id: uuidv4(),
            name,
            // One past the current highest order. (count() + 1 can collide with an existing folder after deletes.)
            order: ((await db.folders.orderBy('order').last())?.order ?? 0) + 1,
            createdAt: Date.now()
        }
        await db.folders.add(folder)
        return folder
    },
    async deleteFolder(id: string): Promise<void> {
        if (id === DEFAULT_FOLDER_ID) throw new Error("Cannot delete the default folder")
        await db.folders.delete(id)
        // Also delete all stickers in this folder (through the sticker service, so they leave any canvas too)
        const stickers = await db.stickers.where('folderId').equals(id).toArray()
        for (const s of stickers) await stickerService.deleteSticker(s.id)
        // where('folderId') — look at the folderId index
        // .equals(id) — find all records where it matches
    },
    async deleteFolderMoveStickers(id: string): Promise<void> {
        if (id === DEFAULT_FOLDER_ID) throw new Error("Cannot delete the default folder")
        // Move all stickers in this folder to the default folder
        await db.stickers.where('folderId').equals(id).modify({ folderId: DEFAULT_FOLDER_ID })
        // Object syntax .modify({ folderId: DEFAULT_FOLDER_ID }) — shorter, cleaner, use when you're just setting fields to fixed values
        // Callback syntax .modify(sticker => { sticker.folderId = DEFAULT_FOLDER_ID }) — more powerful, use when the new value depends on the current record's data
        await db.folders.delete(id)
    },
    async renameFolder(id: string, newName: string): Promise<void> {
        if (id === DEFAULT_FOLDER_ID) throw new Error("Cannot rename the default folder")
        // update(id, changes) — targets a single record by its primary key. Fast and direct.
        // where().equals().modify() — targets multiple records by any indexed field.
        await db.folders.update(id, { name: newName })
    },
    // Swap a folder with its neighbor. direction: -1 = earlier, 1 = later.
    async moveFolder(id: string, direction: -1 | 1): Promise<void> {
        const folders = await folderService.getAllFolders()
        const index = folders.findIndex((f) => f.id === id)
        const target = index + direction
        if (index < 0 || target < 0 || target >= folders.length) return
        const reordered = [...folders]
        ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
        await folderService.reorderFolders(reordered)
    },
    async reorderFolders(folders: Folder[]): Promise<void> {
        // create a Promise for each folder update, collect them all into an array, then wait for all of them to finish.
        await Promise.all(folders.map((folder, index) => {
            return db.folders.update(folder.id, { order: index })
        }))
    }
}