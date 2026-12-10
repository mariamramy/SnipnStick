import { type Sticker } from '../../types'
import { useObjectUrl } from '../../hooks/useObjectUrl'
import { stickerService } from '../../services/sticker'

// One sticker image with its object URL managed (created once, revoked on unmount).
export default function StickerThumb({ sticker, className }: { sticker: Sticker, className?: string }) {
    const url = useObjectUrl(stickerService.getFinalImage(sticker))
    return url ? <img src={url} alt={sticker.name} className={className} draggable={false} /> : null
}
