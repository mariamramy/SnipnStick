import { type EnhancementSettings } from '../types'
import { canvasToBlob, createCanvas, loadImage, MAX_CANVAS_PIXELS } from '../utils/image'
import { runPixelJob } from '../workers/runPixelJob'

// ── Image enhancement ────────────────────────────────────────────────────
// Fixed order: denoise → upscale → sharpen → brightness/contrast/saturation.
//   - Denoise before upscaling, otherwise the upscale enlarges the noise too.
//   - Sharpen after upscaling, because resampling softens edges.
//   - Color last, so the filters above work on the real pixel values.
//
// Rule: filters touch RGB only. Alpha is copied through untouched.
// Rule: when averaging neighbors, weight them by alpha. Fully transparent
// pixels usually store black RGB; if they were averaged in, every sticker
// edge would get a dark halo.
//
// Upscaling here is classic resampling (the browser's high-quality smoothing,
// done in 2x steps), not an AI model. AI upscalers need TensorFlow.js plus a
// large model download and tend to run out of memory on iPad.

export const DEFAULT_ENHANCEMENT: EnhancementSettings = {
    denoiseIntensity: 0,
    upscaleFactor: 1,
    sharpness: 0,
    brightness: 0,
    contrast: 0,
    saturation: 0
}

export const MAX_UPSCALE_INPUT_PX = 2000 // longest side before upscaling, prevents out-of-memory

export function isNeutral(s: EnhancementSettings): boolean {
    return s.denoiseIntensity === 0 && s.upscaleFactor === 1 && s.sharpness === 0
        && s.brightness === 0 && s.contrast === 0 && s.saturation === 0
}

// Alpha-weighted 3x3 box blur of the RGB channels. Returns a new RGB buffer.
function blurRgb(data: Uint8ClampedArray, w: number, h: number): Float32Array {
    const out = new Float32Array(w * h * 3)
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let r = 0, g = 0, b = 0, wsum = 0
            for (let dy = -1; dy <= 1; dy++) {
                const ny = y + dy
                if (ny < 0 || ny >= h) continue
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = x + dx
                    if (nx < 0 || nx >= w) continue
                    const i = (ny * w + nx) * 4
                    const a = data[i + 3]
                    r += data[i] * a; g += data[i + 1] * a; b += data[i + 2] * a
                    wsum += a
                }
            }
            const o = (y * w + x) * 3
            if (wsum > 0) {
                out[o] = r / wsum; out[o + 1] = g / wsum; out[o + 2] = b / wsum
            } else {
                const i = (y * w + x) * 4
                out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2]
            }
        }
    }
    return out
}

// Pure pixel functions below: no DOM, so they also run in the background worker.
export function denoisePixels(d: Uint8ClampedArray, w: number, h: number, intensity: number): void {
    if (intensity <= 0) return
    const t = intensity / 100
    const blurred = blurRgb(d, w, h)
    for (let p = 0, i = 0; p < blurred.length; p += 3, i += 4) {
        d[i] += (blurred[p] - d[i]) * t
        d[i + 1] += (blurred[p + 1] - d[i + 1]) * t
        d[i + 2] += (blurred[p + 2] - d[i + 2]) * t
    }
}

// Unsharp mask: push each pixel away from its blurred version.
function sharpen(d: Uint8ClampedArray, w: number, h: number, sharpness: number): void {
    if (sharpness <= 0) return
    const amount = (sharpness / 100) * 1.5
    const blurred = blurRgb(d, w, h)
    for (let p = 0, i = 0; p < blurred.length; p += 3, i += 4) {
        d[i] += (d[i] - blurred[p]) * amount
        d[i + 1] += (d[i + 1] - blurred[p + 1]) * amount
        d[i + 2] += (d[i + 2] - blurred[p + 2]) * amount
    }
}

function adjustColor(d: Uint8ClampedArray, brightness: number, contrast: number, saturation: number): void {
    if (brightness === 0 && contrast === 0 && saturation === 0) return
    const bOffset = brightness * 1.28                 // -128..128
    const c = contrast * 2.55                         // -255..255
    const cFactor = (259 * (c + 255)) / (255 * (259 - c))
    const sFactor = 1 + saturation / 100              // 0..2
    for (let i = 0; i < d.length; i += 4) {
        let r = d[i] + bOffset, g = d[i + 1] + bOffset, b = d[i + 2] + bOffset
        r = cFactor * (r - 128) + 128
        g = cFactor * (g - 128) + 128
        b = cFactor * (b - 128) + 128
        const gray = 0.299 * r + 0.587 * g + 0.114 * b
        d[i] = gray + (r - gray) * sFactor
        d[i + 1] = gray + (g - gray) * sFactor
        d[i + 2] = gray + (b - gray) * sFactor
    }
}

export function colorAndSharpen(d: Uint8ClampedArray, w: number, h: number, s: { sharpness: number, brightness: number, contrast: number, saturation: number }): void {
    sharpen(d, w, h, s.sharpness)
    adjustColor(d, s.brightness, s.contrast, s.saturation)
}

// Read the canvas pixels, run a pixel job (in the worker if possible), write them back.
async function filterCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, op: string, args: Record<string, number>,
    local: (d: Uint8ClampedArray) => void): Promise<void> {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const pixels = img.data
    const result = await runPixelJob<Uint8ClampedArray>(op, { pixels, width: canvas.width, height: canvas.height, ...args },
        () => { local(pixels); return pixels })
    ctx.putImageData(new ImageData(new Uint8ClampedArray(result), canvas.width, canvas.height), 0, 0)
}

// Largest factor (≤ requested) that keeps the result under the iPad canvas limit.
export function safeUpscaleFactor(width: number, height: number, requested: 1 | 2 | 4): 1 | 2 | 4 {
    const longest = Math.max(width, height)
    const scale = longest > MAX_UPSCALE_INPUT_PX ? MAX_UPSCALE_INPUT_PX / longest : 1
    const w = width * scale, h = height * scale
    for (const f of [4, 2, 1] as const) {
        if (f <= requested && w * f * h * f <= MAX_CANVAS_PIXELS) return f
    }
    return 1
}

function upscale(source: HTMLCanvasElement, factor: 1 | 2 | 4): HTMLCanvasElement {
    if (factor === 1) return source
    let current = source
    const longest = Math.max(source.width, source.height)
    const factorSafe = safeUpscaleFactor(source.width, source.height, factor)
    // Downsize first if the input is too big to enlarge safely.
    if (longest > MAX_UPSCALE_INPUT_PX) {
        const s = MAX_UPSCALE_INPUT_PX / longest
        const [c, cctx] = createCanvas(source.width * s, source.height * s)
        cctx.imageSmoothingQuality = 'high'
        cctx.drawImage(source, 0, 0, c.width, c.height)
        current = c
    }
    // Enlarge in 2x steps; one big jump looks blurrier.
    for (let f = 1; f < factorSafe; f *= 2) {
        const [c, cctx] = createCanvas(current.width * 2, current.height * 2)
        cctx.imageSmoothingEnabled = true
        cctx.imageSmoothingQuality = 'high'
        cctx.drawImage(current, 0, 0, c.width, c.height)
        current = c
    }
    return current
}

export async function enhanceImage(source: Blob, s: EnhancementSettings): Promise<Blob> {
    const image = await loadImage(source)
    let [canvas, ctx] = createCanvas(image.naturalWidth, image.naturalHeight)
    ctx.drawImage(image, 0, 0)

    if (s.denoiseIntensity > 0) {
        await filterCanvas(canvas, ctx, 'denoise', { intensity: s.denoiseIntensity },
            (d) => denoisePixels(d, canvas.width, canvas.height, s.denoiseIntensity))
    }

    const up = upscale(canvas, s.upscaleFactor)
    if (up !== canvas) {
        canvas = up
        ctx = canvas.getContext('2d')!
    }

    if (s.sharpness > 0 || s.brightness !== 0 || s.contrast !== 0 || s.saturation !== 0) {
        const c = canvas, cx = ctx
        await filterCanvas(c, cx, 'colorAndSharpen', { sharpness: s.sharpness, brightness: s.brightness, contrast: s.contrast, saturation: s.saturation },
            (d) => colorAndSharpen(d, c.width, c.height, s))
    }

    return canvasToBlob(canvas)
}
