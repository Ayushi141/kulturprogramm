import { useEffect, type RefObject } from 'react'

/**
 * Keeps a fixed popover inside the window when it grows after it was placed (the event card opens a drawer: on phones
 * the drawer is inside the card, so the card gets taller). When its bottom edge passes the window's, `moveTo` gets the
 * highest top that brings it back in (at least 8 px from the top; the card is never taller than the window).
 * `key` names the open popover: a new one is observed again.
 */
export function useKeepInView(ref: RefObject<HTMLElement | null>, key: string | undefined, moveTo: (top: number) => void) {
  useEffect(() => {
    const el = ref.current
    if (!key || !el) return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect(), m = 8, vh = window.innerHeight
      if (r.bottom > vh - m) moveTo(Math.max(m, vh - r.height - m))
    })
    ro.observe(el)
    return () => ro.disconnect()
    // moveTo is a new function on each render; the observer only needs the current popover
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
