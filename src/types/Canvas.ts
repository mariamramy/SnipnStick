// Types for the two canvas modes. Same rule as Folder/Sticker: shapes only, no logic.
//
// Sizing rule (same as the rest of the app): only WIDTH is stored for a placed
// sticker. Height is always derived from the sticker image's aspect ratio, so
// width and height can never drift apart.
//
// Positions and sizes are stored in real-world centimeters, not pixels.
// Pixels depend on the screen (or the export DPI); centimeters don't.

export interface ObjectPlacement {
    id: string
    stickerId: string
    xCm: number        // top-left of the (unrotated) sticker, from the photo's top-left
    yCm: number
    widthCm: number
    rotation: number   // degrees, rotated around the sticker's center
}

// A photo of a real object (laptop lid, bottle...) plus its real width.
// pxPerCm is derived (photoWidthPx / realWidthCm), never stored.
export interface ObjectCanvas {
    id: string
    name: string
    photo: Blob
    photoWidthPx: number
    photoHeightPx: number
    realWidthCm: number
    placements: ObjectPlacement[]   // embedded: never queried on their own
    createdAt: number
    updatedAt: number
}

export interface PrintPlacement {
    id: string
    stickerId: string
    xCm: number        // top-left of the footprint on the sheet
    yCm: number
    widthCm: number    // width of the sticker image itself (before rotation)
    rotated: boolean   // true = turned 90° clockwise (footprint swaps width/height)
}

export interface PrintCanvas {
    id: string
    name: string
    widthCm: number
    heightCm: number
    dpi: number        // export resolution, default 300
    marginMm: number   // unprintable edge; crop marks sit on this boundary
    spacingMm: number  // minimum gap auto-pack leaves between stickers
    placements: PrintPlacement[]
    createdAt: number
    updatedAt: number
}
