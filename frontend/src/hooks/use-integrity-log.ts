import { useCallback, useEffect, useRef } from 'react'

type EventType = 'tab_hidden' | 'window_blur' | 'copy' | 'paste' | 'page_reload' | 'fullscreen_exit'

interface IntegrityEvent {
  type: EventType
  occurred_at: string
  duration_seconds?: number
  question_number?: number
}

/**
 * Records behaviour that may indicate cheating while a test is running — leaving the tab, switching
 * to another window, copy/paste, reopening the page — and sends it to the server in small batches.
 * Reported back to the candidate via `onLeftAndReturned` so they know it's being recorded.
 */
export function useIntegrityLog({
  testId,
  active,
  questionNumber,
  onLeftAndReturned,
}: {
  testId: string | undefined
  active: boolean
  /** Current question (1-based), read when an event happens. */
  questionNumber: () => number
  onLeftAndReturned?: (seconds: number) => void
}) {
  const queue = useRef<IntegrityEvent[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ignoreNextBlur = useRef(false)
  const latest = useRef({ questionNumber, onLeftAndReturned })
  useEffect(() => {
    latest.current = { questionNumber, onLeftAndReturned }
  })

  const flush = useCallback(
    (keepalive = false) => {
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
      if (!testId || !queue.current.length) return
      const events = queue.current.splice(0, 50)
      // fetch keepalive survives the page closing (unlike axios), so the last event still arrives.
      void fetch(`/api/candidate/${testId}/events`, {
        method: 'POST',
        keepalive,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ events }),
      }).catch(() => {
        queue.current.unshift(...events)
      })
    },
    [testId],
  )

  const record = useCallback(
    (type: EventType, extra: Partial<IntegrityEvent> = {}) => {
      queue.current.push({ type, occurred_at: new Date().toISOString(), question_number: latest.current.questionNumber(), ...extra })
      if (!timer.current) timer.current = setTimeout(() => flush(), 2000)
    },
    [flush],
  )

  useEffect(() => {
    if (!active || !testId) return

    // Opening the test page again mid-test (refresh, second tab, crash recovery).
    const openedKey = `test_${testId}_opened`
    if (sessionStorage.getItem(openedKey)) record('page_reload')
    sessionStorage.setItem(openedKey, '1')

    let hiddenAt: number | null = null
    let blurAt: number | null = null
    let wasHidden = false

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        wasHidden = true
      } else if (hiddenAt !== null) {
        const seconds = Math.round((Date.now() - hiddenAt) / 1000)
        record('tab_hidden', { occurred_at: new Date(hiddenAt).toISOString(), duration_seconds: seconds })
        hiddenAt = null
        latest.current.onLeftAndReturned?.(seconds)
      }
    }
    const onBlur = () => {
      if (ignoreNextBlur.current) return
      blurAt = Date.now()
      wasHidden = false
    }
    const onFocus = () => {
      if (ignoreNextBlur.current) {
        ignoreNextBlur.current = false
        return
      }
      // A tab switch also blurs the window; count it once (as tab_hidden).
      if (blurAt !== null && !wasHidden) {
        const seconds = Math.round((Date.now() - blurAt) / 1000)
        if (seconds >= 1) {
          record('window_blur', { occurred_at: new Date(blurAt).toISOString(), duration_seconds: seconds })
          latest.current.onLeftAndReturned?.(seconds)
        }
      }
      blurAt = null
    }
    const onCopy = () => record('copy')
    const onPaste = () => record('paste')
    const onUnload = () => flush(true)

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    document.addEventListener('copy', onCopy)
    document.addEventListener('paste', onPaste)
    window.addEventListener('pagehide', onUnload)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('paste', onPaste)
      window.removeEventListener('pagehide', onUnload)
      flush(true)
    }
  }, [active, testId, record, flush])

  /** Call before opening a native dialog (e.g. the file picker) so its focus loss isn't logged. */
  const allowNextBlur = useCallback(() => {
    ignoreNextBlur.current = true
  }, [])

  /** Record something the page detects itself (e.g. leaving full screen). */
  const logEvent = useCallback((type: EventType) => record(type), [record])

  return { allowNextBlur, logEvent }
}
