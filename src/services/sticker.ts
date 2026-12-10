import { v4 as uuidv4 } from 'uuid'
import { type Sticker, type StyleSettings, type EnhancementSettings, type CropRegion } from '../types'
import { applyCrop, composeCrop, maskToShape } from './crop'
import { db } from '../db/database'
import { enhanceImage, isNeutral } from './enhancement'
import { renderStyledImage } from './dieCutStyling'
import { canvasToBlob, createCanvas, getImageSize, loadImage } from '../utils/image'

// ── Image pipeline ───────────────────────────────────────────────────────
// originalPng → bgRemovedPng (AI + brush) → enhancedPng → styledPng
// Every stage is stored, and each stage is always rebuilt from the stage
// before it, never from its own previous output. That is what makes editing
// non-destructive: changing an early stage just re-runs the later ones.

// The image the brush edits: the clean cut-out, before enhancement or styling.
function getCutoutImage(s: Sticker): Blob {
    return s.bgRemovedPng ?? s.originalPng
}

// The image styling is applied on top of.
function getStyleSource(s: Sticker): Blob {
    return s.enhancedPng ?? getCutoutImage(s)
}

// Re-runs enhancement (if the sticker has settings) and styling (if it has
// settings) from the cut-out, and refreshes the stored pixel size.
async function rebuildDownstream(s: Sticker): Promise<Sticker> {
    const next = { ...s }
    next.enhancedPng = next.enhancementSettings
        ? await enhanceImage(getCutoutImage(next), next.enhancementSettings)
        : null
    next.styledPng = next.styleSettings
        ? await renderStyledImage(getStyleSource(next), next.styleSettings)
        : null
    const size = await getImageSize(stickerService.getFinalImage(next))
    next.widthPx = size.width
    next.heightPx = size.height
    return next
}

// Every save goes through here. If the sticker is a LAYER of another sticker,
// the parent is flagged so it rebuilds its combined image next time it opens.
async function save(s: Sticker): Promise<void> {
    await db.stickers.put(s)
    if (s.parentId) await db.stickers.update(s.parentId, { layersDirty: true })
}

export const stickerService = {
    async createSticker(stickerName: string, folderId: string, originalPng: Blob, widthPx: number, heightPx: number): Promise<Sticker> {
        const sticker: Sticker = {
            id: uuidv4(),
            name: stickerName,
            folderId: folderId,
            originalPng: originalPng,
            widthPx: widthPx,
            heightPx: heightPx,
            createdAt: Date.now(),
            bgRemovedRawPng: null,
            bgRemovedPng: null,
            enhancedPng: null,
            styledPng: null,
            order: (await db.stickers.count()) + 1,
            tags: [],
            styleSettings: null,
            enhancementSettings: null
        }
        await db.stickers.add(sticker)
        return sticker
    },
    getStickerById(id: string): Promise<Sticker | undefined> {
        return db.stickers.get(id)
    },
    // The most finished stage that exists. This is what lists, canvases and exports show.
    getFinalImage(s: Sticker): Blob {
        return s.styledPng ?? s.enhancedPng ?? s.bgRemovedPng ?? s.originalPng
    },
    getCutoutImage,
    async updateSticker(sticker: Sticker): Promise<void> {
        await save(sticker)
    },
    // Save a new cut-out (after AI removal or a brush stroke) and rebuild the later stages.
    async saveCutout(sticker: Sticker, cutout: Blob, isRawAiResult = false): Promise<Sticker> {
        const base: Sticker = {
            ...sticker,
            bgRemovedPng: cutout,
            bgRemovedRawPng: isRawAiResult ? cutout : sticker.bgRemovedRawPng
        }
        const updated = await rebuildDownstream(base)
        await save(updated)
        return updated
    },
    // Crop the current cut-out. `region` is in cut-out pixels (what the user drew on).
    // The crop is also stored in original-photo pixels, so background removal and
    // the Restore brush can apply exactly the same crop to the untouched original.
    async cropSticker(sticker: Sticker, region: CropRegion): Promise<Sticker> {
        const cutout = await applyCrop(getCutoutImage(sticker), region)
        const base: Sticker = {
            ...sticker,
            crop: composeCrop(sticker.crop, region),
            bgRemovedPng: cutout,
            bgRemovedRawPng: sticker.bgRemovedRawPng ? await applyCrop(sticker.bgRemovedRawPng, region) : null
        }
        const updated = await rebuildDownstream(base)
        await save(updated)
        return updated
    },
    // Undo every crop. The cut-out goes back to the original photo, so any
    // background removal has to be run again.
    async removeCrop(sticker: Sticker): Promise<Sticker> {
        const updated = await rebuildDownstream({ ...sticker, crop: null, bgRemovedPng: null, bgRemovedRawPng: null })
        await save(updated)
        return updated
    },
    // The original photo with the sticker's crop applied. Background removal
    // runs on this, and the Restore brush paints from it.
    async getCroppedOriginal(sticker: Sticker): Promise<Blob> {
        return sticker.crop ? applyCrop(sticker.originalPng, sticker.crop) : sticker.originalPng
    },
    // After background removal: re-apply the crop shape (the AI can fill outside an oval).
    async maskToCrop(sticker: Sticker, image: Blob): Promise<Blob> {
        return sticker.crop ? maskToShape(image, sticker.crop) : image
    },
    async saveEnhancement(sticker: Sticker, settings: EnhancementSettings): Promise<Sticker> {
        const base: Sticker = { ...sticker, enhancementSettings: isNeutral(settings) ? null : { ...settings } }
        const updated = await rebuildDownstream(base)
        await save(updated)
        return updated
    },
    async revertEnhancement(sticker: Sticker): Promise<Sticker> {
        return stickerService.saveEnhancement(sticker, { denoiseIntensity: 0, upscaleFactor: 1, sharpness: 0, brightness: 0, contrast: 0, saturation: 0 })
    },
    // Fast live preview of padding/outline while the sliders move: the same
    // render on a smaller copy (padding scaled to match), so it keeps up on an iPad.
    async previewStyle(sticker: Sticker, settings: StyleSettings, maxSide = 900): Promise<Blob> {
        const source = getStyleSource(sticker)
        const img = await loadImage(source)
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
        if (scale === 1) return renderStyledImage(source, settings)
        const [canvas, ctx] = createCanvas(Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale))
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        return renderStyledImage(await canvasToBlob(canvas), {
            ...settings,
            paddingPx: settings.paddingPx * scale,
            outlineWidthPx: settings.outlineWidthPx > 0 ? Math.max(1, settings.outlineWidthPx * scale) : 0
        })
    },
    async saveStyle(sticker: Sticker, settings: StyleSettings | null): Promise<Sticker> {
        const base: Sticker = { ...sticker, styleSettings: settings ? { ...settings } : null }
        const updated = await rebuildDownstream(base)
        await save(updated)
        return updated
    },
    async moveSticker(stickerId: string, newFolderId: string): Promise<void> {
        await db.stickers.update(stickerId, { folderId: newFolderId })
    },
    async renameSticker(stickerId: string, newName: string): Promise<void> {
        await db.stickers.update(stickerId, { name: newName })
    },
    async duplicateSticker(stickerId: string): Promise<Sticker | undefined> {
        const s = await db.stickers.get(stickerId)
        if (!s) return undefined
        // Blobs are immutable, so sharing them between two records is safe.
        const copy: Sticker = { ...s, id: uuidv4(), name: s.parentId ? s.name : `${s.name} copy`, createdAt: Date.now(), tags: [...s.tags] }
        // A layered sticker needs its own copies of its layers, or editing one copy would change both.
        if (s.layers) {
            copy.layers = []
            for (const layer of s.layers) {
                const child = await stickerService.duplicateSticker(layer.stickerId)
                if (!child) continue
                await db.stickers.update(child.id, { parentId: copy.id })
                copy.layers.push({ ...layer, id: uuidv4(), stickerId: child.id })
            }
        }
        await db.stickers.add(copy)
        return copy
    },
    // Delete, and return a function that puts everything back exactly (for the Undo button).
    async deleteStickerUndoable(stickerId: string): Promise<() => Promise<void>> {
        const s = await db.stickers.get(stickerId)
        const related = [
            ...(s ? [s] : []),
            ...(s?.layers ? await db.stickers.where('id').anyOf(s.layers.map((l) => l.stickerId)).toArray() : []),
            ...(s?.parentId ? [await db.stickers.get(s.parentId)].filter((x): x is Sticker => !!x) : [])
        ]
        const objects = await db.objectCanvases.filter((c) => c.placements.some((p) => p.stickerId === stickerId)).toArray()
        const prints = await db.printCanvases.filter((c) => c.placements.some((p) => p.stickerId === stickerId)).toArray()
        await stickerService.deleteSticker(stickerId)
        return async () => {
            await db.stickers.bulkPut(related)
            await db.objectCanvases.bulkPut(objects)
            await db.printCanvases.bulkPut(prints)
        }
    },
    async deleteSticker(stickerId: string): Promise<void> {
        const s = await db.stickers.get(stickerId)
        await db.stickers.delete(stickerId)
        // A layered sticker takes its hidden layer stickers with it.
        for (const layer of s?.layers ?? []) await db.stickers.delete(layer.stickerId)
        // A layer being deleted leaves its parent's layer list.
        if (s?.parentId) {
            const parent = await db.stickers.get(s.parentId)
            if (parent?.layers) await db.stickers.update(parent.id, { layers: parent.layers.filter((l) => l.stickerId !== stickerId), layersDirty: true })
        }
        // Remove it from any canvas too, so canvases never point at a missing sticker.
        await db.objectCanvases.toCollection().modify((c) => {
            c.placements = c.placements.filter((p) => p.stickerId !== stickerId)
        })
        await db.printCanvases.toCollection().modify((c) => {
            c.placements = c.placements.filter((p) => p.stickerId !== stickerId)
        })
    },
    // How many canvases use this sticker. Used to warn before deleting.
    async countCanvasUses(stickerId: string): Promise<number> {
        const objects = await db.objectCanvases.filter((c) => c.placements.some((p) => p.stickerId === stickerId)).count()
        const prints = await db.printCanvases.filter((c) => c.placements.some((p) => p.stickerId === stickerId)).count()
        return objects + prints
    },
    async getAllStickersbyFolder(id: string): Promise<Sticker[]> {
        return (await db.stickers.where('folderId').equals(id).toArray()).sort((a, b) => a.createdAt - b.createdAt)
    },
    async getAllStickers(): Promise<Sticker[]> {
        // Layers are stored as stickers too, but they are not shown in the library.
        return (await db.stickers.toArray()).filter((s) => !s.parentId)
    }
}
