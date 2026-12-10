// ── Background pixel work ────────────────────────────────────────────────
// Die-cut and Enhance loop over every pixel in JavaScript. On the main thread
// that freezes the screen (no scrolling, no taps) for a second or more on a
// big photo. So the loops run in a Web Worker, a separate thread.
//
// Rule: only plain data crosses to the worker (pixel arrays, numbers,
// settings). Decoding and encoding images stays here, where the browser does
// it natively and fast.
// If workers aren't available, the same function runs here instead.

type Job = { resolve: (v: unknown) => void, reject: (e: Error) => void }

let worker: Worker | null | undefined
let nextId = 1
const jobs = new Map<number, Job>()

function getWorker(): Worker | null {
    if (worker !== undefined) return worker
    try {
        worker = new Worker(new URL('./pixelWorker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (e: MessageEvent<{ id: number, result?: unknown, error?: string }>) => {
            const job = jobs.get(e.data.id)
            if (!job) return
            jobs.delete(e.data.id)
            if (e.data.error) job.reject(new Error(e.data.error))
            else job.resolve(e.data.result)
        }
        worker.onerror = () => {
            // The worker itself broke: fail what's waiting, and run future jobs here.
            for (const job of jobs.values()) job.reject(new Error('Background worker stopped'))
            jobs.clear()
            worker?.terminate()
            worker = null
        }
    } catch {
        worker = null
    }
    return worker
}

export async function runPixelJob<T>(op: string, payload: unknown, fallback: () => T): Promise<T> {
    const w = getWorker()
    if (!w) return fallback()
    try {
        return await new Promise<T>((resolve, reject) => {
            const id = nextId++
            jobs.set(id, { resolve: resolve as (v: unknown) => void, reject })
            w.postMessage({ id, op, payload })
        })
    } catch {
        return fallback() // the payload was copied, not moved, so it's still usable here
    }
}
