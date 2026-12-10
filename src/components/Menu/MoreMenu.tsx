import { useEffect, useRef, useState, type ReactNode } from 'react'
import './MoreMenu.css'

// A "⋯" button that opens a small menu. Closes on outside tap, Escape,
// or after picking an item.
export interface MenuItem {
    label: string
    onSelect?: () => void
    danger?: boolean
    checked?: boolean
    heading?: boolean      // a non-clickable section title
    hidden?: boolean
}

export default function MoreMenu({ items, label = 'More', icon }: { items: MenuItem[], label?: string, icon?: ReactNode }) {
    const [open, setOpen] = useState(false)
    const ref = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (!open) return
        const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
        document.addEventListener('pointerdown', onDown)
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
    }, [open])

    return (
        <div className="more-menu" ref={ref}>
            <button className="more-menu-button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
                {icon ?? <span aria-hidden>⋯</span>}
            </button>
            {open && (
                <div className="more-menu-list" role="menu">
                    {items.filter((i) => !i.hidden).map((item, i) => item.heading ? (
                        <div key={i} className="more-menu-heading">{item.label}</div>
                    ) : (
                        <button key={i} role="menuitem" className={`more-menu-item ${item.danger ? 'danger' : ''}`}
                            onClick={() => { setOpen(false); item.onSelect?.() }}>
                            <span>{item.label}</span>
                            {item.checked && <span aria-label="current">✓</span>}
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}
