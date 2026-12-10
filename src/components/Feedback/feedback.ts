// ── In-app messages instead of browser pop-ups ───────────────────────────
// The browser's confirm() box is grey, blocks everything, and looks out of
// place in an installed iPad app. These show inside the app instead:
//   toast(...)          a small message at the bottom, optionally with Undo
//   confirmAction(...)  a sheet asking yes/no, resolves true or false
// Rule: prefer "do it, then offer Undo" over "ask first". Ask first only
// when undo isn't possible.

export interface Toast { id: number, message: string, actionLabel?: string, onAction?: () => void }
export interface ConfirmRequest { title: string, message?: string, confirmLabel: string, danger?: boolean, resolve: (ok: boolean) => void }

interface State { toasts: Toast[], confirm: ConfirmRequest | null }

let state: State = { toasts: [], confirm: null }
const listeners = new Set<() => void>()
let nextId = 1

function set(next: State) {
    state = next
    listeners.forEach((l) => l())
}

export const feedbackStore = {
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
    get: () => state
}

export function dismissToast(id: number) {
    set({ ...state, toasts: state.toasts.filter((t) => t.id !== id) })
}

export function toast(message: string, action?: { label: string, run: () => void | Promise<void> }, ms = 5000) {
    const id = nextId++
    const t: Toast = { id, message }
    if (action) {
        t.actionLabel = action.label
        t.onAction = () => { dismissToast(id); void action.run() }
    }
    set({ ...state, toasts: [...state.toasts.slice(-2), t] })
    window.setTimeout(() => dismissToast(id), ms)
}

export function confirmAction(opts: { title: string, message?: string, confirmLabel?: string, danger?: boolean }): Promise<boolean> {
    return new Promise((resolve) => {
        state.confirm?.resolve(false)
        set({ ...state, confirm: { confirmLabel: 'OK', ...opts, resolve } })
    })
}

export function answerConfirm(ok: boolean) {
    const c = state.confirm
    set({ ...state, confirm: null })
    c?.resolve(ok)
}
