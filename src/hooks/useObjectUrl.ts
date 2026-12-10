import { useEffect, useState } from 'react'

// Rule: URL.createObjectURL inside render leaks memory. Every render makes a new
// URL and nothing ever frees it. This hook makes one URL per Blob and revokes it
// when the Blob changes or the component unmounts.
export function useObjectUrl(blob: Blob | null | undefined): string | undefined {
    const [entry, setEntry] = useState<{ blob: Blob, url: string } | null>(null)

    useEffect(() => {
        if (!blob) return
        const url = URL.createObjectURL(blob)
        // Syncing with a browser resource is what effects are for; the URL has to
        // be created here (not in render) so the cleanup can revoke it.
        setEntry({ blob, url }) // eslint-disable-line react-hooks/set-state-in-effect
        return () => URL.revokeObjectURL(url)
    }, [blob])

    // Only hand out the URL if it belongs to the current Blob.
    return blob && entry?.blob === blob ? entry.url : undefined
}
