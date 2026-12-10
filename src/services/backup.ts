import { db } from '../db/database'

// ── Backup & restore ─────────────────────────────────────────────────────
// Everything lives in the browser's database on this one device. If Safari
// clears website data, or the iPad is replaced, it's gone. A backup is one
// .json file holding every folder, sticker (with its images), object and
// print sheet. Save it to Files / iCloud Drive; restore it on any device.
//
// Images (Blobs) can't go in JSON directly, so each becomes
// { "__blob": "<base64>", "type": "image/png" }.
// The file is built from many small pieces (Blob parts) instead of one giant
// string, so a big library doesn't run the iPad out of memory.

const FORMAT = 'snipnstick-backup'
const VERSION = 1

function blobToBase64(b: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
        r.onerror = () => reject(r.error)
        r.readAsDataURL(b)
    })
}

// Turn a record into JSON pieces, replacing every Blob with its base64 form.
async function encodeRecord(value: unknown, parts: BlobPart[]): Promise<void> {
    if (value instanceof Blob) {
        parts.push(`{"__blob":"`, await blobToBase64(value), `","type":${JSON.stringify(value.type)}}`)
    } else if (Array.isArray(value)) {
        parts.push('[')
        for (let i = 0; i < value.length; i++) {
            if (i) parts.push(',')
            await encodeRecord(value[i], parts)
        }
        parts.push(']')
    } else if (value && typeof value === 'object') {
        parts.push('{')
        let first = true
        for (const [k, v] of Object.entries(value)) {
            if (v === undefined) continue
            if (!first) parts.push(',')
            first = false
            parts.push(JSON.stringify(k), ':')
            await encodeRecord(v, parts)
        }
        parts.push('}')
    } else {
        parts.push(JSON.stringify(value ?? null))
    }
}

function decode(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(decode)
    if (value && typeof value === 'object') {
        const o = value as Record<string, unknown>
        if (typeof o.__blob === 'string') {
            const bin = atob(o.__blob)
            const bytes = new Uint8Array(bin.length)
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
            return new Blob([bytes], { type: typeof o.type === 'string' ? o.type : 'image/png' })
        }
        return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decode(v)]))
    }
    return value
}

export const backupService = {
    async exportLibrary(): Promise<{ blob: Blob, stickers: number }> {
        const [folders, stickers, objectCanvases, printCanvases] = await Promise.all([
            db.folders.toArray(), db.stickers.toArray(), db.objectCanvases.toArray(), db.printCanvases.toArray()
        ])
        const parts: BlobPart[] = [`{"format":"${FORMAT}","version":${VERSION},"exportedAt":${Date.now()},`]
        const tables = { folders, stickers, objectCanvases, printCanvases }
        const names = Object.keys(tables) as (keyof typeof tables)[]
        for (let t = 0; t < names.length; t++) {
            parts.push(`${JSON.stringify(names[t])}:[`)
            const rows = tables[names[t]]
            for (let i = 0; i < rows.length; i++) {
                if (i) parts.push(',')
                await encodeRecord(rows[i], parts)
            }
            parts.push(t < names.length - 1 ? '],' : ']')
        }
        parts.push('}')
        return { blob: new Blob(parts, { type: 'application/json' }), stickers: stickers.filter((s) => !s.parentId).length }
    },

    // Adds the backup's items to this device. Items with the same id (already
    // here from the same backup) are replaced; nothing else is deleted.
    async importLibrary(file: Blob): Promise<{ stickers: number, folders: number }> {
        let data: Record<string, unknown>
        try {
            data = JSON.parse(await file.text())
        } catch {
            throw new Error('That file isn\'t a SnipNStick backup.')
        }
        if (data.format !== FORMAT) throw new Error('That file isn\'t a SnipNStick backup.')
        const get = (k: string) => (Array.isArray(data[k]) ? (data[k] as unknown[]).map(decode) : []) as never[]
        const folders = get('folders'), stickers = get('stickers')
        await db.transaction('rw', [db.folders, db.stickers, db.objectCanvases, db.printCanvases], async () => {
            await db.folders.bulkPut(folders)
            await db.stickers.bulkPut(stickers)
            await db.objectCanvases.bulkPut(get('objectCanvases'))
            await db.printCanvases.bulkPut(get('printCanvases'))
        })
        return { folders: folders.length, stickers: (stickers as { parentId?: string }[]).filter((s) => !s.parentId).length }
    }
}
