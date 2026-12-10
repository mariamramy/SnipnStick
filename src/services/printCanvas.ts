import { v4 as uuidv4 } from 'uuid'
import { type PrintCanvas, type PrintPlacement } from '../types'
import { db } from '../db/database'
import { packRectangles } from './packing'

export const SHEET_PRESETS = [
    { name: 'A4', widthCm: 21, heightCm: 29.7 },
    { name: 'US Letter', widthCm: 21.59, heightCm: 27.94 },
    { name: 'A5', widthCm: 14.8, heightCm: 21 },
    { name: 'A3', widthCm: 29.7, heightCm: 42 }
]

export const printCanvasService = {
    getPrintCanvases(): Promise<PrintCanvas[]> {
        return db.printCanvases.orderBy('updatedAt').reverse().toArray()
    },
    getPrintCanvas(id: string): Promise<PrintCanvas | undefined> {
        return db.printCanvases.get(id)
    },
    async createPrintCanvas(data: Pick<PrintCanvas, 'name' | 'widthCm' | 'heightCm' | 'dpi' | 'marginMm' | 'spacingMm'>): Promise<PrintCanvas> {
        const canvas: PrintCanvas = { ...data, id: uuidv4(), placements: [], createdAt: Date.now(), updatedAt: Date.now() }
        await db.printCanvases.add(canvas)
        return canvas
    },
    async updatePrintCanvas(id: string, patch: Partial<Omit<PrintCanvas, 'id'>>): Promise<void> {
        await db.printCanvases.update(id, { ...patch, updatedAt: Date.now() })
    },
    async savePlacements(id: string, placements: PrintPlacement[]): Promise<void> {
        await db.printCanvases.update(id, { placements, updatedAt: Date.now() })
    },
    async restorePrintCanvas(c: PrintCanvas): Promise<void> {
        await db.printCanvases.put(c)
    },
    async deletePrintCanvas(id: string): Promise<void> {
        await db.printCanvases.delete(id)
    },
    newPlacement(stickerId: string, widthCm: number, xCm = 0, yCm = 0): PrintPlacement {
        return { id: uuidv4(), stickerId, xCm, yCm, widthCm, rotated: false }
    }
}

// ── Derived values. Never stored, always calculated. ──────────────────────

// Height of the sticker image itself (before rotation), from its aspect ratio.
export function placementHeightCm(p: PrintPlacement, aspect: number): number {
    return p.widthCm / aspect
}

// The area a placement takes up on the sheet (rotation swaps the sides).
export function footprintCm(p: PrintPlacement, aspect: number): { w: number, h: number } {
    const h = placementHeightCm(p, aspect)
    return p.rotated ? { w: h, h: p.widthCm } : { w: p.widthCm, h }
}

// Effective print resolution: how many image pixels land in each inch of paper.
export function effectiveDpi(p: PrintPlacement, imageWidthPx: number): number {
    return imageWidthPx / (p.widthCm / 2.54)
}

// Auto-arrange inside the margins. Returns new placements plus the ids that did not fit.
export function autoPack(
    sheet: PrintCanvas,
    aspects: Record<string, number>
): { placements: PrintPlacement[], unplacedIds: string[] } {
    const margin = sheet.marginMm / 10
    const spacing = sheet.spacingMm / 10
    const items = sheet.placements
        .filter((p) => aspects[p.stickerId])
        .map((p) => ({ id: p.id, width: p.widthCm, height: placementHeightCm(p, aspects[p.stickerId]) }))

    const result = packRectangles(items, sheet.widthCm - margin * 2, sheet.heightCm - margin * 2, spacing)
    const byId = new Map(result.placed.map((r) => [r.id, r]))

    const placements = sheet.placements.map((p) => {
        const r = byId.get(p.id)
        if (!r) return p
        return { ...p, xCm: r.x + margin, yCm: r.y + margin, rotated: r.rotated }
    })
    return { placements, unplacedIds: result.unplaced }
}
