import { type Folder } from "./Folder";

export interface StyleSettings {
    paddingPx: number;
    paddingColor: string;
    outlineColor: string;
    outlineWidthPx: number;
    cornerStyle: "sharp" | "round";
}

export interface EnhancementSettings{
  denoiseIntensity: number; // 0-100
  upscaleFactor: 1 | 2 | 4;
  
  sharpness: number          // 0-100
  brightness: number         // -100 to 100
  contrast: number           // -100 to 100
  saturation: number         // -100 to 100
}

// Crop rectangle in ORIGINAL photo pixels, plus the shape kept inside it.
// Path points are fractions (0..1) of the rectangle.
export interface CropShape {
    kind: 'rect' | 'ellipse' | 'path'
    points?: [number, number][]
}

export interface CropRegion {
    x: number
    y: number
    w: number
    h: number
    shape: CropShape
}

// One layer inside a layered sticker. The layer's image is a separate (hidden)
// Sticker record, so every editing tool works on a layer exactly as on a sticker.
// Positions are in artboard pixels; height is derived from the layer image's aspect ratio.
export interface LayerPlacement {
    id: string
    stickerId: string     // the hidden child sticker holding this layer's image
    x: number             // top-left of the (unrotated) layer
    y: number
    width: number
    rotation: number      // degrees, around the layer's center
    visible: boolean
}

export interface Sticker {
    id: string;
    name: string;
    folderId: Folder['id'] | null // index access- grabs the type of id field from the Folder fileand it links it to folder 
    // If we ever changed Folder.id from string to something else, folderId on Sticker would automatically update too. It's about staying in sync rather than copying and pasting string everywhere.
    order: number;
    createdAt: number;
    tags: string[];

    // image layers
    originalPng: Blob
    bgRemovedRawPng: Blob | null   // straight out of the AI, before any brush
    bgRemovedPng: Blob  | null     // after user touch-up
    enhancedPng: Blob | null
    styledPng: Blob | null

    // dimensions of the final styled image
    widthPx: number
    heightPx: number

    // Settings for each layer
    styleSettings: StyleSettings | null;
    crop?: CropRegion | null;
    // Layers (all optional: plain stickers don't have them)
    parentId?: string | null;          // set on a layer's hidden sticker: the sticker it belongs to
    layers?: LayerPlacement[];         // set on a layered sticker, bottom layer first
    artboard?: { width: number, height: number }
    layersDirty?: boolean;             // a layer changed since the composite was last rebuilt      // optional: stickers saved before cropping existed don't have it
    enhancementSettings: EnhancementSettings | null;
}