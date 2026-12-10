// ── MaxRects bin packing ─────────────────────────────────────────────────
// Problem: fit rectangles onto one sheet, wasting as little space as possible.
//
// The packer keeps a list of FREE rectangles (empty areas, which may overlap
// each other). Start: one free rectangle = the whole sheet.
// For each sticker (biggest first):
//   1. Try every free rectangle, in both orientations (0° and 90°).
//   2. Pick the spot where the sticker fits most snugly: the smallest
//      leftover on its shorter side ("best short side fit").
//   3. Cut the placed rectangle out of every free rectangle it overlaps.
//      Each cut leaves up to 4 smaller free rectangles around it.
//   4. Drop free rectangles that sit entirely inside another one.
// Spacing is handled by packing every sticker as (size + spacing) on a sheet
// that is also (size + spacing), so the gaps come out exactly right.

export interface PackItem {
    id: string
    width: number
    height: number
}

export interface PackResult {
    placed: { id: string, x: number, y: number, rotated: boolean }[]
    unplaced: string[]
}

interface Rect { x: number, y: number, w: number, h: number }

function contains(a: Rect, b: Rect): boolean {
    return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h
}

function splitFree(free: Rect, used: Rect): Rect[] {
    // No overlap: free rectangle stays as it is.
    if (used.x >= free.x + free.w || used.x + used.w <= free.x ||
        used.y >= free.y + free.h || used.y + used.h <= free.y) {
        return [free]
    }
    const out: Rect[] = []
    if (used.x > free.x) out.push({ x: free.x, y: free.y, w: used.x - free.x, h: free.h })                           // left
    if (used.x + used.w < free.x + free.w) out.push({ x: used.x + used.w, y: free.y, w: free.x + free.w - (used.x + used.w), h: free.h }) // right
    if (used.y > free.y) out.push({ x: free.x, y: free.y, w: free.w, h: used.y - free.y })                           // top
    if (used.y + used.h < free.y + free.h) out.push({ x: free.x, y: used.y + used.h, w: free.w, h: free.y + free.h - (used.y + used.h) }) // bottom
    return out
}

export function packRectangles(items: PackItem[], sheetW: number, sheetH: number, spacing: number, allowRotation = true): PackResult {
    let free: Rect[] = [{ x: 0, y: 0, w: sheetW + spacing, h: sheetH + spacing }]
    const placed: PackResult['placed'] = []
    const unplaced: string[] = []
    const EPS = 1e-9

    const sorted = [...items].sort((a, b) => (b.width * b.height) - (a.width * a.height))

    for (const item of sorted) {
        let best: { rect: Rect, rotated: boolean, short: number, long: number } | null = null
        const options = allowRotation ? [false, true] : [false]
        for (const rotated of options) {
            const w = (rotated ? item.height : item.width) + spacing
            const h = (rotated ? item.width : item.height) + spacing
            for (const f of free) {
                if (w > f.w + EPS || h > f.h + EPS) continue
                const leftoverW = f.w - w, leftoverH = f.h - h
                const short = Math.min(leftoverW, leftoverH)
                const long = Math.max(leftoverW, leftoverH)
                if (!best || short < best.short - EPS || (Math.abs(short - best.short) < EPS && long < best.long)) {
                    best = { rect: { x: f.x, y: f.y, w, h }, rotated, short, long }
                }
            }
        }
        if (!best) { unplaced.push(item.id); continue }

        placed.push({ id: item.id, x: best.rect.x, y: best.rect.y, rotated: best.rotated })
        free = free.flatMap((f) => splitFree(f, best.rect))
        free = free.filter((a, i) => !free.some((b, j) => i !== j && contains(b, a) && !(contains(a, b) && j > i)))
    }

    return { placed, unplaced }
}
