import { useEffect, useSyncExternalStore } from 'react'
import { answerConfirm, dismissToast, feedbackStore } from './feedback'
import './Feedback.css'

// Renders the toasts and the confirm sheet. Mounted once, in App.
export default function FeedbackHost() {
    const { toasts, confirm } = useSyncExternalStore(feedbackStore.subscribe, feedbackStore.get)

    useEffect(() => {
        if (!confirm) return
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') answerConfirm(false)
            if (e.key === 'Enter') answerConfirm(true)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [confirm])

    return (
        <>
            <div className="toast-stack" aria-live="polite">
                {toasts.map((t) => (
                    <div key={t.id} className="toast" onClick={() => dismissToast(t.id)}>
                        <span>{t.message}</span>
                        {t.actionLabel && (
                            <button className="toast-action" onClick={(e) => { e.stopPropagation(); t.onAction?.() }}>{t.actionLabel}</button>
                        )}
                    </div>
                ))}
            </div>
            {confirm && (
                <div className="confirm-backdrop" onClick={() => answerConfirm(false)}>
                    <div className="confirm-sheet" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                        <h3>{confirm.title}</h3>
                        {confirm.message && <p>{confirm.message}</p>}
                        <div className="confirm-actions">
                            <button onClick={() => answerConfirm(false)}>Cancel</button>
                            <button autoFocus className={confirm.danger ? 'danger' : 'primary'} onClick={() => answerConfirm(true)}>{confirm.confirmLabel}</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    )
}
