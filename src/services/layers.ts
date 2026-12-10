import { v4 as uuidv4 } from 'uuid'
import { type LayerPlacement, type Sticker } from '../types'
import { db } from '../db/database'
import { stickerService } from './sticker'
import { canvasToBlob, createCanvas, getImageSize, loadImage, MAX_CANVAS_PIXELS } from '../utils/image'

// ── Layers ───────────────────────────────────────────────────────────────
// A layered sticker is built from several images stacked on an "artboard".
//
// Rule: each layer's image is its own (hidden) Sticker record, with parentId
// pointing at the layered sticker. So a layer has the full pipeline:
// background removal, crop, touch-up, enhance, die-cut padding. "Edit layer"
// just opens the normal editor on that hidden sticker.
//
// The layered sticker's own pipeline starts from the COMBINED image:
//   layers → composite → (whole-sticker) enhance → (whole-sticker) die-cut
// That's how padding can go on at any stage: on one layer, on a merged group
// of layers, or around the whole sticker.
//
// Merging = draw some layers into one image and make that a new single layer.
// Their separate layers are gone after that (Undo in the editor brings them back).

export interface LayerImage { sticker: Sticker, img: HTMLImageElement, aspect: number }

export function layerHeight(l: LayerPlacement, aspect: number): number {
    return l.width / aspect
}

// Axis-aligned box around a (possibly rotated) layer, in artboard pixels.
export function layerBounds(l: LayerPlacement, aspect: number) {
    const w = l.width, h = l.width / aspect
    const rad = (l.rotation * Math.PI) / 180
    const bw = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad))
    const bh = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))
    const cx = l.x + w / 2, cy = l.y + h / 2
    return { x1: cx - bw / 2, y1: cy - bh / 2, x2: cx + bw / 2, y2: cy + bh / 2 }
}

export async function loadLayerImages(parent: Sticker): Promise<Record<string, LayerImage>> {
    const out: Record<string, LayerImage> = {}
    for (const l of parent.layers ?? []) {
        const s = await stickerService.getStickerById(l.stickerId)
        if (!s) continue
        const img = await loadImage(stickerService.getFinalImage(s))
        out[l.stickerId] = { sticker: s, img, aspect: img.naturalWidth / img.naturalHeight }
    }
    return out
}

// Draw layers (bottom first) onto one canvas just big enough to hold them.
// Returns the image and where its top-left sits on the artboard.
async function renderLayers(layers: LayerPlacement[], images: Record<string, LayerImage>): Promise<{ blob: Blob, x: number, y: number, w: number, h: number } | null> {
    const drawable = layers.filter((l) => images[l.stickerId])
    if (drawable.length === 0) return null
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const l of drawable) {
        const b = layerBounds(l, images[l.stickerId].aspect)
        x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2)
    }
    x1 = Math.floor(x1); y1 = Math.floor(y1)
    let w = Math.ceil(x2) - x1, h = Math.ceil(y2) - y1
    // Stay under the iPad canvas limit by drawing smaller if needed.
    const scale = Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / (w * h)))
    w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale))
    const [canvas, ctx] = createCanvas(w, h)
    ctx.imageSmoothingQuality = 'high'
    for (const l of drawable) {
        const li = images[l.stickerId]
        const lw = l.width * scale, lh = layerHeight(l, li.aspect) * scale
        ctx.save()
        ctx.translate((l.x - x1) * scale + lw / 2, (l.y - y1) * scale + lh / 2)
        ctx.rotate((l.rotation * Math.PI) / 180)
        ctx.drawImage(li.img, -lw / 2, -lh / 2, lw, lh)
        ctx.restore()
    }
    return { blob: await canvasToBlob(canvas), x: x1, y: y1, w: w / scale, h: h / scale }
}

async function newChild(parent: Sticker, name: string, image: Blob): Promise<Sticker> {
    const { width, height } = await getImageSize(image)
    const child = await stickerService.createSticker(name, '', image, width, height)
    const updated: Sticker = { ...child, folderId: null, parentId: parent.id }
    await db.stickers.put(updated)
    return updated
}

export const layerService = {
    // Turn a plain sticker into a layered one. Its current cut-out (crop,
    // background removal, touch-up) becomes Layer 1. Whole-sticker enhance and
    // die-cut stay on the parent, so they now wrap around all layers.
    async convertToLayers(s: Sticker): Promise<Sticker> {
        const child: Sticker = {
            ...s,
            id: uuidv4(),
            name: 'Layer 1',
            folderId: null,
            parentId: s.id,
            enhancedPng: null, enhancementSettings: null,
            styledPng: null, styleSettings: null,
            layers: undefined, artboard: undefined, layersDirty: false
        }
        const size = await getImageSize(stickerService.getCutoutImage(s))
        child.widthPx = size.width; child.heightPx = size.height
        await db.stickers.add(child)
        const parent: Sticker = {
            ...s,
            layers: [{ id: uuidv4(), stickerId: child.id, x: 0, y: 0, width: size.width, rotation: 0, visible: true }],
            artboard: { width: size.width, height: size.height }
        }
        await db.stickers.put(parent)
        return parent
    },

    // A new photo goes in the middle of the artboard at half its width (or its own size if smaller).
    async addLayerFromImage(parent: Sticker, image: Blob, name: string): Promise<Sticker> {
        const child = await newChild(parent, name, image)
        return layerService.addPlacement(parent, child, child.widthPx, child.heightPx)
    },

    // Copy an existing library sticker in as a layer (its finished look, padding included).
    async addLayerFromSticker(parent: Sticker, source: Sticker): Promise<Sticker> {
        const finished = stickerService.getFinalImage(source)
        const child = await newChild(parent, source.name, finished)
        return layerService.addPlacement(parent, child, child.widthPx, child.heightPx)
    },

    async addPlacement(parent: Sticker, child: Sticker, w: number, h: number): Promise<Sticker> {
        const art = parent.artboard ?? { width: w, height: h }
        const width = Math.min(w, art.width * 0.5)
        const height = width * (h / w)
        const layer: LayerPlacement = {
            id: uuidv4(), stickerId: child.id,
            x: (art.width - width) / 2, y: (art.height - height) / 2,
            width, rotation: 0, visible: true
        }
        const updated: Sticker = { ...parent, layers: [...(parent.layers ?? []), layer], layersDirty: true }
        await db.stickers.put(updated)
        return updated
    },

    // Save positions/order/visibility. The combined image is rebuilt separately (compose).
    async saveLayers(parent: Sticker, layers: LayerPlacement[]): Promise<Sticker> {
        const updated: Sticker = { ...parent, layers, layersDirty: true }
        await db.stickers.put(updated)
        return updated
    },

    async deleteLayer(parent: Sticker, layerId: string): Promise<Sticker> {
        const updated: Sticker = { ...parent, layers: (parent.layers ?? []).filter((l) => l.id !== layerId), layersDirty: true }
        await db.stickers.put(updated)
        // The layer's hidden sticker is not deleted yet: Undo in the editor may bring
        // the layer back. cleanupOrphans removes it the next time the editor opens.
        return updated
    },

    // Rebuild the layered sticker's image from its visible layers, then re-run
    // its whole-sticker enhance and die-cut on top.
    async compose(parent: Sticker): Promise<Sticker> {
        const images = await loadLayerImages(parent)
        const visible = (parent.layers ?? []).filter((l) => l.visible)
        const rendered = await renderLayers(visible, images)
        if (!rendered) {
            const cleared: Sticker = { ...parent, layersDirty: false }
            await db.stickers.put(cleared)
            return cleared
        }
        const base: Sticker = {
            ...parent,
            originalPng: rendered.blob,
            bgRemovedPng: rendered.blob,
            bgRemovedRawPng: null,
            crop: null,
            layersDirty: false
        }
        return stickerService.saveCutout(base, rendered.blob)
    },

    // Merge the chosen layers into one new layer, placed where the topmost of them was.
    async mergeLayers(parent: Sticker, layerIds: string[]): Promise<Sticker> {
        const layers = parent.layers ?? []
        const chosen = layers.filter((l) => layerIds.includes(l.id))
        if (chosen.length < 2) return parent
        const images = await loadLayerImages(parent)
        const rendered = await renderLayers(chosen, images)
        if (!rendered) return parent
        const names = chosen.map((l) => images[l.stickerId]?.sticker.name).filter(Boolean)
        const child = await newChild(parent, `Merged (${names.length})`, rendered.blob)
        const merged: LayerPlacement = { id: uuidv4(), stickerId: child.id, x: rendered.x, y: rendered.y, width: rendered.w, rotation: 0, visible: true }
        const topIndex = Math.max(...chosen.map((l) => layers.indexOf(l)))
        const next: LayerPlacement[] = []
        layers.forEach((l, i) => {
            if (i === topIndex) next.push(merged)
            else if (!layerIds.includes(l.id)) next.push(l)
        })
        const updated: Sticker = { ...parent, layers: next, layersDirty: true }
        await db.stickers.put(updated)
        return updated
    },

    // Delete hidden layer stickers that no layered sticker points at any more
    // (left behind by deleted or merged layers). Runs when the editor opens.
    async cleanupOrphans(parent: Sticker): Promise<void> {
        const inUse = new Set((parent.layers ?? []).map((l) => l.stickerId))
        const children = await db.stickers.filter((s) => s.parentId === parent.id).toArray()
        for (const c of children) if (!inUse.has(c.id)) await db.stickers.delete(c.id)
    }
}
