import { type PrintCanvas, type PrintPlacement } from '../types'
import { stickerService } from './sticker'
import { footprintCm, placementHeightCm } from './printCanvas'
import { traceCutPaths } from './cutPath'
import { canvasToBlob, createCanvas, loadImage, MAX_CANVAS_PIXELS } from '../utils/image'

// ── Print sheet export ───────────────────────────────────────────────────
// Everything is drawn from real-world sizes:  pixels = cm / 2.54 × DPI.
// A rotated placement is drawn by moving to the footprint's top-right corner
// and turning the canvas 90° clockwise, so the image's top-left lands there.

const CM_PER_INCH = 2.54

interface LoadedSticker { img: HTMLImageElement, blob: Blob, aspect: number }

async function loadStickers(sheet: PrintCanvas): Promise<Map<string, LoadedSticker>> {
    const map = new Map<string, LoadedSticker>()
    for (const id of new Set(sheet.placements.map((p) => p.stickerId))) {
        const sticker = await stickerService.getStickerById(id)
        if (!sticker) continue
        const blob = stickerService.getFinalImage(sticker)
        const img = await loadImage(blob)
        map.set(id, { img, blob, aspect: img.naturalWidth / img.naturalHeight })
    }
    return map
}

// The DPI actually used: the sheet's DPI, lowered if the sheet would be too big
// a canvas for iPad Safari.
export function exportDpi(sheet: PrintCanvas): number {
    const wIn = sheet.widthCm / CM_PER_INCH, hIn = sheet.heightCm / CM_PER_INCH
    const maxDpi = Math.floor(Math.sqrt(MAX_CANVAS_PIXELS / (wIn * hIn)))
    return Math.min(sheet.dpi, maxDpi)
}

export async function renderSheet(sheet: PrintCanvas, background: string | null): Promise<{ canvas: HTMLCanvasElement, dpi: number }> {
    const dpi = exportDpi(sheet)
    const pxPerCm = dpi / CM_PER_INCH
    const [canvas, ctx] = createCanvas(sheet.widthCm * pxPerCm, sheet.heightCm * pxPerCm)
    if (background) {
        ctx.fillStyle = background
        ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    ctx.imageSmoothingQuality = 'high'
    const stickers = await loadStickers(sheet)
    for (const p of sheet.placements) {
        const s = stickers.get(p.stickerId)
        if (!s) continue
        drawPlacement(ctx, p, s, pxPerCm)
    }
    return { canvas, dpi }
}

function drawPlacement(ctx: CanvasRenderingContext2D, p: PrintPlacement, s: LoadedSticker, pxPerCm: number): void {
    const w = p.widthCm * pxPerCm
    const h = placementHeightCm(p, s.aspect) * pxPerCm
    const fp = footprintCm(p, s.aspect)
    ctx.save()
    if (p.rotated) {
        ctx.translate((p.xCm + fp.w) * pxPerCm, p.yCm * pxPerCm)
        ctx.rotate(Math.PI / 2)
    } else {
        ctx.translate(p.xCm * pxPerCm, p.yCm * pxPerCm)
    }
    ctx.drawImage(s.img, 0, 0, w, h)
    ctx.restore()
}

export async function exportPNG(sheet: PrintCanvas): Promise<{ blob: Blob, dpi: number }> {
    // Transparent background: the paper is the background.
    const { canvas, dpi } = await renderSheet(sheet, null)
    return { blob: await canvasToBlob(canvas), dpi }
}

// PDF at the sheet's real size, with corner crop marks on the margin line.
export async function exportPDF(sheet: PrintCanvas): Promise<{ blob: Blob, dpi: number }> {
    const { jsPDF } = await import('jspdf') // loaded only when needed
    const { canvas, dpi } = await renderSheet(sheet, '#ffffff')
    const wMm = sheet.widthCm * 10, hMm = sheet.heightCm * 10
    const pdf = new jsPDF({
        unit: 'mm',
        format: [wMm, hMm],
        orientation: wMm > hMm ? 'landscape' : 'portrait',
        compress: true
    })
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, wMm, hMm, undefined, 'FAST')

    // Crop marks: short lines at each corner of the margin boundary, drawn in
    // the margin (outside the artwork) so they never print over a sticker.
    const m = sheet.marginMm
    if (m >= 2) {
        const gap = 1, len = Math.min(m - gap, 6)
        pdf.setLineWidth(0.15)
        pdf.setDrawColor(0, 0, 0)
        const corners: [number, number, number, number][] = [
            [m, m, -1, -1], [wMm - m, m, 1, -1], [m, hMm - m, -1, 1], [wMm - m, hMm - m, 1, 1]
        ]
        for (const [x, y, sx, sy] of corners) {
            pdf.line(x + sx * gap, y, x + sx * (gap + len), y)   // horizontal mark
            pdf.line(x, y + sy * gap, x, y + sy * (gap + len))   // vertical mark
        }
    }
    return { blob: pdf.output('blob'), dpi }
}

// SVG in millimeters: one closed path per sticker outline, for cutting machines.
export async function exportSVGCutPaths(sheet: PrintCanvas): Promise<Blob> {
    const stickers = await loadStickers(sheet)
    const traced = new Map<string, [number, number][][]>()
    for (const [id, s] of stickers) traced.set(id, await traceCutPaths(s.blob))

    const wMm = sheet.widthCm * 10, hMm = sheet.heightCm * 10
    const fmt = (n: number) => n.toFixed(2)
    const paths: string[] = []

    for (const p of sheet.placements) {
        const s = stickers.get(p.stickerId)
        const polys = traced.get(p.stickerId)
        if (!s || !polys) continue
        const w = p.widthCm * 10
        const h = placementHeightCm(p, s.aspect) * 10
        const x0 = p.xCm * 10, y0 = p.yCm * 10
        for (const poly of polys) {
            const pts = poly.map(([u, v]) => {
                const lx = u * w, ly = v * h // local mm, unrotated
                // 90° clockwise: (lx, ly) → (h − ly, lx)
                return p.rotated ? [x0 + h - ly, y0 + lx] : [x0 + lx, y0 + ly]
            })
            const d = 'M' + pts.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join(' L') + ' Z'
            paths.push(`  <path d="${d}"/>`)
        }
    }

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(wMm)}mm" height="${fmt(hMm)}mm" viewBox="0 0 ${fmt(wMm)} ${fmt(hMm)}">
 <g id="cut" fill="none" stroke="#ff0000" stroke-width="0.1">
${paths.join('\n')}
 </g>
</svg>
`
    return new Blob([svg], { type: 'image/svg+xml' })
}
