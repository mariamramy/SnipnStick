import { type CropRegion } from '../types'
import { canvasToBlob, createCanvas, loadImage } from '../utils/image'

// ── Crop ─────────────────────────────────────────────────────────────────
// A crop is a rectangle (x, y, w, h in pixels) plus a shape inside it:
//   rect    → keep the whole rectangle (rectangle and square crops)
//   ellipse → keep the oval that fits the rectangle (oval and circle crops)
//   path    → keep the inside of a hand-drawn outline (freestyle crop)
// Path points are stored as fractions 0..1 of the rectangle, so the same
// shape works at any size.
//
// Applying a crop: make a canvas the size of the rectangle, clip it to the
// shape, and draw the image shifted so the rectangle's corner lands at 0,0.
// Everything outside the shape stays transparent. The result is trimmed to
// the rectangle, so a cropped sticker has no empty border.

function traceShape(ctx: CanvasRenderingContext2D, region: CropRegion): void {
    const { w, h, shape } = region
    ctx.beginPath()
    if (shape.kind === 'ellipse') {
        ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
    } else if (shape.kind === 'path' && shape.points && shape.points.length >= 3) {
        shape.points.forEach(([u, v], i) => (i === 0 ? ctx.moveTo(u * w, v * h) : ctx.lineTo(u * w, v * h)))
        ctx.closePath()
    } else {
        ctx.rect(0, 0, w, h)
    }
}

export async function applyCrop(source: Blob, region: CropRegion): Promise<Blob> {
    const img = await loadImage(source)
    const [canvas, ctx] = createCanvas(region.w, region.h)
    traceShape(ctx, region)
    ctx.clip()
    ctx.drawImage(img, -region.x, -region.y)
    return canvasToBlob(canvas)
}

// Re-apply only the shape (no move, no trim) to an image that is already the
// crop's size. Used after background removal, whose output can spill outside it.
export async function maskToShape(source: Blob, region: CropRegion): Promise<Blob> {
    if (region.shape.kind === 'rect') return source
    return applyCrop(source, { ...region, x: 0, y: 0 })
}

// A crop drawn on an image that was ALREADY cropped is relative to that crop.
// Convert it to original-photo pixels so it can always be re-applied to the original.
export function composeCrop(previous: CropRegion | null | undefined, next: CropRegion): CropRegion {
    if (!previous) return next
    return { ...next, x: previous.x + next.x, y: previous.y + next.y }
}
