import { v4 as uuidv4 } from 'uuid'
import { type ObjectCanvas, type ObjectPlacement } from '../types'
import { db } from '../db/database'
import { getImageSize } from '../utils/image'

export const objectCanvasService = {
    async getObjectCanvases(): Promise<ObjectCanvas[]> {
        return (await db.objectCanvases.orderBy('updatedAt').reverse().toArray())
    },
    getObjectCanvas(id: string): Promise<ObjectCanvas | undefined> {
        return db.objectCanvases.get(id)
    },
    async createObjectCanvas(name: string, photo: Blob, realWidthCm: number): Promise<ObjectCanvas> {
        const { width, height } = await getImageSize(photo)
        const canvas: ObjectCanvas = {
            id: uuidv4(),
            name,
            photo,
            photoWidthPx: width,
            photoHeightPx: height,
            realWidthCm,
            placements: [],
            createdAt: Date.now(),
            updatedAt: Date.now()
        }
        await db.objectCanvases.add(canvas)
        return canvas
    },
    async updateObjectCanvas(id: string, patch: Partial<Omit<ObjectCanvas, 'id'>>): Promise<void> {
        await db.objectCanvases.update(id, { ...patch, updatedAt: Date.now() })
    },
    // Placements are saved as one array. The editor keeps the array in state
    // and writes it back whole when a change is committed (e.g. on drag end).
    async savePlacements(id: string, placements: ObjectPlacement[]): Promise<void> {
        await db.objectCanvases.update(id, { placements, updatedAt: Date.now() })
    },
    async restoreObjectCanvas(c: ObjectCanvas): Promise<void> {
        await db.objectCanvases.put(c)
    },
    async deleteObjectCanvas(id: string): Promise<void> {
        await db.objectCanvases.delete(id)
    },
    newPlacement(stickerId: string, xCm: number, yCm: number, widthCm: number): ObjectPlacement {
        return { id: uuidv4(), stickerId, xCm, yCm, widthCm, rotation: 0 }
    }
}

// Derived height of the object: photo aspect ratio times the real width.
export function objectRealHeightCm(c: ObjectCanvas): number {
    return c.realWidthCm * (c.photoHeightPx / c.photoWidthPx)
}
