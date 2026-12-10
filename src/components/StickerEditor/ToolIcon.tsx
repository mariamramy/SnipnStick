// Small line icons for the editor toolbar. Inline SVG: no icon library, no
// network request, and they take the button's text color (currentColor).

export type IconName = 'undo' | 'magic' | 'crop' | 'brush' | 'sparkle' | 'diecut' | 'lasso' | 'rect' | 'square' | 'circle' | 'oval' | 'layers' | 'redo' | 'eye' | 'eyeOff'

const PATHS: Record<IconName, React.ReactNode> = {
    undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
    magic: <><path d="m15 4 1.5 3L20 8.5 16.5 10 15 13l-1.5-3L10 8.5 13.5 7z" /><path d="M4 20 13 11" /></>,
    crop: <><path d="M6 2v14a2 2 0 0 0 2 2h14" /><path d="M18 22V8a2 2 0 0 0-2-2H2" /></>,
    brush: <><path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L11 15.8 8.2 13z" /><path d="M7 14.5c-2 0-3.5 1.5-3.5 3.5 0 1.2-.8 2-1.5 2.5 3 1 7 .5 7.5-3.5" /></>,
    sparkle: <><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /><path d="m6.3 6.3 2.1 2.1M15.6 15.6l2.1 2.1M6.3 17.7l2.1-2.1M15.6 8.4l2.1-2.1" /></>,
    diecut: <><path d="M12 3 14.6 8.6 20.5 9.3 16.2 13.4 17.3 19.3 12 16.4 6.7 19.3 7.8 13.4 3.5 9.3 9.4 8.6z" strokeDasharray="2.5 2" /></>,
    lasso: <><path d="M7 21c2-1 2.5-3 1.5-4.5" /><path d="M8.5 16.5C4.5 15.5 3 13 3 11c0-4 4-7 9-7s9 3 9 7-4 6.5-9 6.5c-1.3 0-2.5-.2-3.5-.5z" /></>,
    rect: <rect x="3" y="6" width="18" height="12" rx="1" />,
    square: <rect x="5" y="5" width="14" height="14" rx="1" />,
    circle: <circle cx="12" cy="12" r="8" />,
    oval: <ellipse cx="12" cy="12" rx="10" ry="6.5" />,
    redo: <><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13" /></>,
    eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
    eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
    layers: <><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></>
}

export default function ToolIcon({ name }: { name: IconName }) {
    return (
        <svg className="tool-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {PATHS[name]}
        </svg>
    )
}
