// ── Die-cut padding/outline styling ──────────────────────────────────────
// Goal: instead of a rectangular border, grow a colored halo that follows
// the sticker's actual silhouette (like a sticker die-cut line), with
// smooth, round edges rather than blocky/faceted ones.

import { canvasToBlob, createCanvas, loadImage } from '../utils/image'
import { runPixelJob } from '../workers/runPixelJob'

const ALPHA_THRESHOLD = 24 // pixels with alpha above this count as "sticker"
const EDGE_FEATHER_PX = 1 // anti-aliasing width of each ring edge, in pixels (1 = crisp but not jagged)
const MASK_SMOOTH_PASSES = 1 // light blur on the silhouette mask to remove single-pixel notches
const OUTLINE_SMOOTHING_PX = 3 // blur radius applied to the distance field itself — smooths the actual contour/curve of the outline, not just individual pixels. Bigger = rounder line, but can soften sharp points.

function clamp(v: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, v))
}

function hexToRgb(hex: string): [number, number, number] {
    const clean = hex.replace('#', '')
    const bigint = parseInt(clean, 16)
    return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255]
}

/**
 * Smooths a 0/1 mask by averaging each pixel with its neighbors and
 * re-thresholding. This removes single-pixel notches/spikes along the
 * silhouette edge (e.g. leftover jagged bits from brush-erasing) so the
 * distance transform doesn't turn them into bumps on the outline.
 */
function smoothMask(mask: Uint8Array<ArrayBufferLike>, width: number, height: number, passes: number): Uint8Array<ArrayBufferLike> {
    let current = mask
    for (let p = 0; p < passes; p++) {
        const next = new Uint8Array(width * height)
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let sum = 0
                let count = 0
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const nx = x + dx
                        const ny = y + dy
                        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
                        sum += current[ny * width + nx]
                        count++
                    }
                }
                next[y * width + x] = (sum / count) >= 0.5 ? 1 : 0
            }
        }
        current = next
    }
    return current
}

/**
 * Exact 1D squared-distance transform (Felzenszwalb & Huttenlocher).
 * Used as a building block for the exact 2D transform below. Unlike a
 * chamfer sweep (which only checks 8 neighbor directions and therefore
 * produces slightly faceted/octagonal edges), this computes the true
 * nearest distance for every position, so curved edges stay round.
 */
function distanceTransform1D(f: Float64Array<ArrayBufferLike>): Float64Array<ArrayBufferLike> {
    const n = f.length
    const d = new Float64Array(n)
    const v = new Int32Array(n)
    const z = new Float64Array(n + 1)
    let k = 0
    v[0] = 0
    z[0] = -Infinity
    z[1] = Infinity
    for (let q = 1; q < n; q++) {
        let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
        while (s <= z[k]) {
            k--
            s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
        }
        k++
        v[k] = q
        z[k] = s
        z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < n; q++) {
        while (z[k + 1] < q) k++
        d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]
    }
    return d
}

/**
 * Exact squared Euclidean distance transform, run column-wise then
 * row-wise. Produces a per-pixel "distance to nearest sticker pixel"
 * map with no directional bias, so halos grow as true circles/curves
 * around the silhouette instead of faceted approximations.
 */
function exactDistanceTransform(mask: Uint8Array<ArrayBufferLike>, width: number, height: number): Float64Array<ArrayBufferLike> {
    const INF = 1e20
    const g = new Float64Array(width * height)
    for (let i = 0; i < g.length; i++) g[i] = mask[i] ? 0 : INF

    const colBuf = new Float64Array(height)
    for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) colBuf[y] = g[y * width + x]
        const colOut = distanceTransform1D(colBuf)
        for (let y = 0; y < height; y++) g[y * width + x] = colOut[y]
    }

    const rowBuf = new Float64Array(width)
    for (let y = 0; y < height; y++) {
        const base = y * width
        for (let x = 0; x < width; x++) rowBuf[x] = g[base + x]
        const rowOut = distanceTransform1D(rowBuf)
        for (let x = 0; x < width; x++) g[base + x] = rowOut[x]
    }

    return g
}

/**
 * One box blur pass: replaces each value with the average of itself and
 * `radius` neighbors on each side, done separately for rows then columns.
 * Running this 3 times in a row is a well-known cheap approximation of a
 * true Gaussian blur (each pass rounds off the result a bit more).
 */
function boxBlurPass(src: Float64Array<ArrayBufferLike>, width: number, height: number, radius: number): Float64Array<ArrayBufferLike> {
    if (radius <= 0) return src

    // Horizontal pass
    const temp = new Float64Array(width * height)
    for (let y = 0; y < height; y++) {
        const base = y * width
        let sum = 0
        for (let x = -radius; x <= radius; x++) {
            sum += src[base + clamp(x, 0, width - 1)]
        }
        for (let x = 0; x < width; x++) {
            temp[base + x] = sum / (radius * 2 + 1)
            const addX = clamp(x + radius + 1, 0, width - 1)
            const removeX = clamp(x - radius, 0, width - 1)
            sum += src[base + addX] - src[base + removeX]
        }
    }

    // Vertical pass
    const out = new Float64Array(width * height)
    for (let x = 0; x < width; x++) {
        let sum = 0
        for (let y = -radius; y <= radius; y++) {
            sum += temp[clamp(y, 0, height - 1) * width + x]
        }
        for (let y = 0; y < height; y++) {
            out[y * width + x] = sum / (radius * 2 + 1)
            const addY = clamp(y + radius + 1, 0, height - 1)
            const removeY = clamp(y - radius, 0, height - 1)
            sum += temp[addY * width + x] - temp[removeY * width + x]
        }
    }

    return out
}

/**
 * Smooths the distance field so the outline's CONTOUR (its actual curve
 * shape) comes out rounder, not just its pixel edges. Blurring the mask
 * only cleans up single-pixel notches; blurring the distance field
 * smooths the whole boundary line the outline is traced from.
 */
function smoothDistanceField(dist: Float64Array<ArrayBufferLike>, width: number, height: number, radiusPx: number): Float64Array<ArrayBufferLike> {
    const radius = Math.round(radiusPx)
    if (radius <= 0) return dist
    let result = dist
    for (let i = 0; i < 3; i++) {
        result = boxBlurPass(result, width, height, radius)
    }
    return result
}

export interface DieCutSettings { paddingPx: number; paddingColor: string; outlineWidthPx: number; outlineColor: string }

export interface RingLayer { data: Uint8ClampedArray, width: number, height: number, expand: number }

/**
 * The pixel math of the die-cut, with no DOM use, so it can run in a Web
 * Worker (see workers/pixelWorker.ts) and keep the screen smooth.
 * Input: the sticker's RGBA pixels. Output: the padding+outline ring on a
 * canvas `expand` px bigger on each side (the sticker is drawn on top later).
 */
export function buildRingLayer(source: Uint8ClampedArray, w: number, h: number, settings: DieCutSettings): RingLayer {
    const paddingPx = Math.max(0, Math.round(settings.paddingPx))
    const outlineWidthPx = Math.max(0, Math.round(settings.outlineWidthPx))
    const expand = paddingPx + outlineWidthPx // how much bigger the canvas needs to be on each side
    const newW = w + expand * 2
    const newH = h + expand * 2
    if (expand === 0) return { data: new Uint8ClampedArray(newW * newH * 4), width: newW, height: newH, expand }

    // Step 1: build the silhouette mask on the LARGER canvas
    // (the umbrella sits in the middle, offset by `expand` on each side).
    let mask: Uint8Array<ArrayBufferLike> = new Uint8Array(newW * newH)
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const alpha = source[(y * w + x) * 4 + 3]
            if (alpha > ALPHA_THRESHOLD) {
                mask[(y + expand) * newW + (x + expand)] = 1
            }
        }
    }

    // Step 1b: smooth away single-pixel notches along the edge so
    // they don't get baked into the outline as tiny bumps.
    if (MASK_SMOOTH_PASSES > 0) {
        mask = smoothMask(mask, newW, newH, MASK_SMOOTH_PASSES)
    }

    // Step 2: for every pixel, how far is it from the umbrella's edge?
    // (exact distance, not an 8-direction approximation — this is
    // what keeps curved edges looking round instead of faceted.)
    // SIGNED distance: positive outside the sticker, negative inside.
    // Why signed: an unsigned field is flat (0) inside and slopes up outside,
    // a sharp crease right at the sticker's edge. Smoothing that crease
    // flattened the slope, so small paddings (whose edge sits near the
    // crease) came out blurry. A signed field slopes evenly through the
    // edge, so smoothing keeps every ring edge sharp.
    const outside = exactDistanceTransform(mask, newW, newH)
    const inverse = new Uint8Array(mask.length)
    for (let i = 0; i < mask.length; i++) inverse[i] = mask[i] ? 0 : 1
    const inside = exactDistanceTransform(inverse, newW, newH)
    let dist: Float64Array<ArrayBufferLike> = new Float64Array(outside.length)
    for (let i = 0; i < outside.length; i++) {
        dist[i] = mask[i] ? 0.5 - Math.sqrt(inside[i]) : Math.sqrt(outside[i]) - 0.5
    }

    // Step 2b: smooth the CONTOUR itself, not just individual pixels —
    // this is what rounds off wobbles along the outline's curve.
    // Small paddings get less smoothing, so they keep the shape's detail.
    dist = smoothDistanceField(dist, newW, newH, Math.min(OUTLINE_SMOOTHING_PX, Math.max(1, paddingPx / 3)))

    // Step 3: turn that distance map into colored rings.
    //   distance <= paddingPx                         -> padding color
    //   paddingPx < distance <= paddingPx+outlineWidth -> outline color
    //   distance > paddingPx+outlineWidth              -> transparent
    const [pr, pg, pb] = hexToRgb(settings.paddingColor)
    const [orr, og, ob] = hexToRgb(settings.outlineColor)
    const outerRadius = paddingPx + outlineWidthPx
    const layer = { data: new Uint8ClampedArray(newW * newH * 4) }

    for (let i = 0; i < newW * newH; i++) {
        const d = dist[i]
        if (d > outerRadius + 2) continue

        // Anti-alias over ~1 pixel. Divided by how fast the distance changes
        // here (its slope), so the edge is the same width everywhere.
        const x = i % newW, y = (i - x) / newW
        const gx = (dist[y * newW + Math.min(newW - 1, x + 1)] - dist[y * newW + Math.max(0, x - 1)]) / 2
        const gy = (dist[Math.min(newH - 1, y + 1) * newW + x] - dist[Math.max(0, y - 1) * newW + x]) / 2
        const feather = EDGE_FEATHER_PX * Math.max(0.5, Math.hypot(gx, gy))
        const outerCoverage = clamp((outerRadius - d) / feather + 0.5, 0, 1)
        if (outerCoverage <= 0) continue

        const paddingCoverage = outlineWidthPx > 0 ? clamp((paddingPx - d) / feather + 0.5, 0, 1) : 1

        const idx = i * 4
        // Blend between outline color and padding color depending on
        // which ring this pixel falls in.
        layer.data[idx] = orr + (pr - orr) * paddingCoverage
        layer.data[idx + 1] = og + (pg - og) * paddingCoverage
        layer.data[idx + 2] = ob + (pb - ob) * paddingCoverage
        layer.data[idx + 3] = Math.round(outerCoverage * 255)
    }
    return { data: layer.data, width: newW, height: newH, expand }
}

/**
 * Renders the sticker with die-cut style padding/outline that follows the
 * sticker's silhouette, instead of a rectangular border.
 * The heavy part runs in a background worker when the browser allows it.
 */
export async function renderStyledImage(source: Blob, settings: DieCutSettings): Promise<Blob> {
    const image = await loadImage(source)
    const w = image.naturalWidth
    const h = image.naturalHeight
    const [sourceCanvas, sourceCtx] = createCanvas(w, h)
    sourceCtx.drawImage(image, 0, 0)
    const pixels = sourceCtx.getImageData(0, 0, w, h).data

    const ring = await runPixelJob<RingLayer>('dieCut', { pixels, width: w, height: h, settings },
        () => buildRingLayer(pixels, w, h, settings))

    const [canvas, ctx] = createCanvas(ring.width, ring.height)
    if (ring.expand > 0) ctx.putImageData(new ImageData(new Uint8ClampedArray(ring.data), ring.width, ring.height), 0, 0)
    // Paste the original sticker back on top, centered.
    ctx.drawImage(sourceCanvas, ring.expand, ring.expand)
    return canvasToBlob(canvas)
}
