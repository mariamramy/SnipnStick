import { useEffect, useState } from 'react'

// Like useElementWidth, but width AND height. The sticker editor uses it to
// fit the picture into whatever space is left between the header and the tools.
export function useElementSize(): [(el: HTMLElement | null) => void, { width: number, height: number }] {
    const [element, setElement] = useState<HTMLElement | null>(null)
    const [size, setSize] = useState({ width: 0, height: 0 })
    useEffect(() => {
        if (!element) return
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect
            setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [element])
    return [setElement, size]
}
