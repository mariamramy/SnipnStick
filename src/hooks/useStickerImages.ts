import { useEffect, useState } from 'react'
import { type Sticker } from '../types'
import { stickerService } from '../services/sticker'
import { loadImage } from '../utils/image'

export interface StickerImage {
    sticker: Sticker
    url: string
    widthPx: number
    heightPx: number
    aspect: number   // width / height. Derived, never stored.
}

// Loads the final image (styled > enhanced > bg-removed > original) for a set of
// sticker ids. Canvases use this to get both a displayable URL and the true
// pixel size, which is what the aspect ratio (and so every derived height) comes from.
export function useStickerImages(stickerIds: string[]): Record<string, StickerImage> {
    const [images, setImages] = useState<Record<string, StickerImage>>({})
    const key = [...new Set(stickerIds)].sort().join(',')

    useEffect(() => {
        let cancelled = false
        const urls: string[] = []
        async function load() {
            const ids = key ? key.split(',') : []
            const result: Record<string, StickerImage> = {}
            for (const id of ids) {
                const sticker = await stickerService.getStickerById(id)
                if (!sticker) continue
                const blob = stickerService.getFinalImage(sticker)
                const img = await loadImage(blob)
                const url = URL.createObjectURL(blob)
                urls.push(url)
                result[id] = {
                    sticker, url,
                    widthPx: img.naturalWidth,
                    heightPx: img.naturalHeight,
                    aspect: img.naturalWidth / img.naturalHeight
                }
            }
            if (!cancelled) setImages(result)
        }
        void load()
        return () => {
            cancelled = true
            urls.forEach((u) => URL.revokeObjectURL(u))
        }
    }, [key])

    return images
}
