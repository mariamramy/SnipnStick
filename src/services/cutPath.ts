// ── Cut path tracing ─────────────────────────────────────────────────────
// A cutting machine (Cricut, Silhouette) needs the OUTLINE of each sticker as
// a vector path. We get it from the sticker's alpha channel:
//   1. Threshold alpha into a 0/1 mask (at a reduced size; plenty for a cut line).
//   2. Moore-neighbor tracing: start at the first solid pixel found scanning
//      top-to-bottom, then walk clockwise around the shape's border, always
//      keeping empty space on one side, until we are back at the start.
//      This gives the OUTER border only, so holes inside a sticker are ignored
//      (you don't want the machine cutting holes inside a die-cut sticker).
//   3. Flood-fill the traced piece so the scan skips it, and repeat for any
//      separate pieces.
//   4. Simplify with Ramer-Douglas-Peucker: drop points that sit almost on
//      the straight line between their neighbors. Thousands of points become
//      a few hundred, with no visible change.
// Output points are normalized 0..1 (fraction of image width/height), so the
// caller can scale them to any placement size.

import { loadImage, createCanvas } from '../utils/image'

const TRACE_MAX_SIDE = 600
const ALPHA_CUTOFF = 128
const MIN_PIECE_PIXELS = 30
const SIMPLIFY_EPSILON = 0.8 // in traced pixels

// Clockwise with y pointing down: E, SE, S, SW, W, NW, N, NE
const DX = [1, 1, 0, -1, -1, -1, 0, 1]
const DY = [0, 1, 1, 1, 0, -1, -1, -1]

function dirIndex(dx: number, dy: number): number {
    for (let i = 0; i < 8; i++) if (DX[i] === dx && DY[i] === dy) return i
    return 4
}

type Pt = [number, number]

function traceBorder(mask: Uint8Array, w: number, h: number, sx: number, sy: number): Pt[] {
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1
    const pts: Pt[] = [[sx, sy]]
    let cx = sx, cy = sy
    let back = 4 // we arrived from the west (scan order guarantees west is empty)
    let second: Pt | null = null
    const maxSteps = w * h * 4

    for (let step = 0; step < maxSteps; step++) {
        let found = -1
        for (let i = 1; i <= 8; i++) {
            const d = (back + i) % 8
            if (solid(cx + DX[d], cy + DY[d])) { found = d; break }
        }
        if (found < 0) break // a single isolated pixel

        const prev = (found + 7) % 8
        const bx = cx + DX[prev], by = cy + DY[prev]
        const nx = cx + DX[found], ny = cy + DY[found]

        // Jacob's stopping rule: back at the start AND about to repeat the first move.
        if (cx === sx && cy === sy && second && nx === second[0] && ny === second[1]) break
        if (!second) second = [nx, ny]

        back = dirIndex(bx - nx, by - ny)
        cx = nx; cy = ny
        pts.push([cx, cy])
    }
    if (pts.length > 1 && pts[pts.length - 1][0] === sx && pts[pts.length - 1][1] === sy) pts.pop()
    return pts
}

function floodFill(mask: Uint8Array, visited: Uint8Array, w: number, h: number, sx: number, sy: number): number {
    const stack = [sy * w + sx]
    visited[sy * w + sx] = 1
    let count = 0
    while (stack.length) {
        const i = stack.pop()!
        count++
        const x = i % w, y = (i - x) / w
        for (let d = 0; d < 8; d++) {
            const nx = x + DX[d], ny = y + DY[d]
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const j = ny * w + nx
            if (mask[j] && !visited[j]) { visited[j] = 1; stack.push(j) }
        }
    }
    return count
}

function perpendicularDistance(p: Pt, a: Pt, b: Pt): number {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const len = Math.hypot(dx, dy)
    if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1])
    return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len
}

function simplify(points: Pt[], epsilon: number): Pt[] {
    if (points.length < 3) return points
    const keep = new Uint8Array(points.length)
    keep[0] = keep[points.length - 1] = 1
    const stack: [number, number][] = [[0, points.length - 1]]
    while (stack.length) {
        const [s, e] = stack.pop()!
        let maxD = 0, idx = -1
        for (let i = s + 1; i < e; i++) {
            const d = perpendicularDistance(points[i], points[s], points[e])
            if (d > maxD) { maxD = d; idx = i }
        }
        if (idx >= 0 && maxD > epsilon) {
            keep[idx] = 1
            stack.push([s, idx], [idx, e])
        }
    }
    return points.filter((_, i) => keep[i])
}

// Returns one closed polygon per separate piece, points normalized 0..1.
export async function traceCutPaths(image: Blob): Promise<Pt[][]> {
    const img = await loadImage(image)
    const scale = Math.min(1, TRACE_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))
    const [, ctx] = createCanvas(w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h).data

    const mask = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) mask[i] = data[i * 4 + 3] >= ALPHA_CUTOFF ? 1 : 0

    const visited = new Uint8Array(w * h)
    const paths: Pt[][] = []
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x
            if (!mask[i] || visited[i]) continue
            // Only start on a pixel whose west neighbor is empty (true for the first pixel of each piece).
            const pixels = floodFill(mask, visited, w, h, x, y)
            if (pixels < MIN_PIECE_PIXELS) continue
            const border = traceBorder(mask, w, h, x, y)
            if (border.length < 3) continue
            // Close the loop for simplification, then use pixel centers.
            const closed = simplify([...border, border[0]], SIMPLIFY_EPSILON)
            closed.pop()
            paths.push(closed.map(([px, py]) => [(px + 0.5) / w, (py + 0.5) / h]))
        }
    }
    // Images with no transparency (never had the background removed): cut the rectangle.
    if (paths.length === 0) paths.push([[0, 0], [1, 0], [1, 1], [0, 1]])
    return paths
}
