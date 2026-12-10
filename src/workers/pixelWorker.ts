/// <reference lib="webworker" />
// Runs in a background thread. See runPixelJob.ts.
import { buildRingLayer, type DieCutSettings } from '../services/dieCutStyling'
import { colorAndSharpen, denoisePixels } from '../services/enhancement'

interface Msg { id: number, op: string, payload: Record<string, unknown> }

self.onmessage = (e: MessageEvent<Msg>) => {
    const { id, op, payload } = e.data
    try {
        let result: unknown
        if (op === 'dieCut') {
            const p = payload as { pixels: Uint8ClampedArray, width: number, height: number, settings: DieCutSettings }
            result = buildRingLayer(p.pixels, p.width, p.height, p.settings)
        } else if (op === 'denoise') {
            const p = payload as { pixels: Uint8ClampedArray, width: number, height: number, intensity: number }
            denoisePixels(p.pixels, p.width, p.height, p.intensity)
            result = p.pixels
        } else if (op === 'colorAndSharpen') {
            const p = payload as { pixels: Uint8ClampedArray, width: number, height: number, sharpness: number, brightness: number, contrast: number, saturation: number }
            colorAndSharpen(p.pixels, p.width, p.height, p)
            result = p.pixels
        } else {
            throw new Error(`Unknown job: ${op}`)
        }
        self.postMessage({ id, result })
    } catch (err) {
        self.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
    }
}
