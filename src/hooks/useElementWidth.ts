import { useEffect, useState } from 'react'

// Tracks an element's width. Canvases use it to work out how many screen
// pixels one centimeter is (stage width ÷ real width), so the same layout
// fits a laptop screen or an iPad in portrait.
//
// Returns a "callback ref" (pass it as ref={...}). A plain useRef wouldn't work
// here: the element only appears after the data has loaded, and an effect that
// read ref.current on the first render would never see it.
export function useElementWidth(): [(el: HTMLElement | null) => void, number] {
    const [element, setElement] = useState<HTMLElement | null>(null)
    const [width, setWidth] = useState(0)
    useEffect(() => {
        if (!element) return
        const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
        observer.observe(element)
        return () => observer.disconnect()
    }, [element])
    return [setElement, width]
}
