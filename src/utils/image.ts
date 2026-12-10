// Small browser helpers shared by services and components. No app logic here.

// Biggest canvas iPad/iPhone Safari will draw (about 16.7 million pixels).
// Anything larger silently renders blank, so every canvas we create is kept under this.
export const MAX_CANVAS_PIXELS = 16_000_000

export function loadImage(blob: Blob): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob)
        const img = new Image()
        img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not load image')) }
        img.src = url
    })
}

export async function getImageSize(blob: Blob): Promise<{ width: number, height: number }> {
    const img = await loadImage(blob)
    return { width: img.naturalWidth, height: img.naturalHeight }
}

export function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width))
    canvas.height = Math.max(1, Math.round(height))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Unable to create drawing context')
    return [canvas, ctx]
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Unable to encode image')), type)
    })
}

export function safeFileName(name: string, fallback = 'sticker'): string {
    return name
        .replace(/\.[a-z0-9]+$/i, '')          // drop an existing extension
        .replace(/[^a-z0-9._-]+/gi, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '') || fallback
}

// Same trick as the sticker save button: object URL + hidden <a download>.
// On iPad, Safari shows its download sheet, and the file lands in the Files app.
export function downloadBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    // Give Safari a moment to start the download before the URL dies.
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
