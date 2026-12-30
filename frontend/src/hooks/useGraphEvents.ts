import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { apiClient } from '@/api/client'
import type { SSEEventPayload, SSEEventType } from '@/types/api'

const GRAPH_INVALIDATING_EVENTS: SSEEventType[] = [
  'note.processing',
  'note.processed',
  'note.retrying',
  'note.failed',
  'worker.paused',
  'demo.reset',
  'workspace.cleared',
]

export function useGraphEvents(
  onEvent?: (event: SSEEventPayload) => void,
  enabled = true,
) {
  const queryClient = useQueryClient()
  const callbackRef = useRef(onEvent)

  useEffect(() => {
    callbackRef.current = onEvent
  }, [onEvent])

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      return
    }

    const source = new EventSource(apiClient.getEventsUrl())

    const listeners: Array<[SSEEventType, EventListener]> = GRAPH_INVALIDATING_EVENTS.map(
      (eventType) => {
        const handler: EventListener = (rawEvent) => {
          const messageEvent = rawEvent as MessageEvent<string>
          let data: Record<string, unknown> = {}
          try {
            data = JSON.parse(messageEvent.data) as Record<string, unknown>
          } catch {
            data = {}
          }

          void queryClient.invalidateQueries({ queryKey: ['graph'] })
          void queryClient.invalidateQueries({ queryKey: ['health'] })
          if (typeof data.note_id === 'string') {
            void queryClient.invalidateQueries({ queryKey: ['note', data.note_id] })
          } else {
            void queryClient.invalidateQueries({ queryKey: ['note'] })
          }

          callbackRef.current?.({ type: eventType, data })
        }
        return [eventType, handler]
      },
    )

    for (const [eventType, handler] of listeners) {
      source.addEventListener(eventType, handler)
    }

    return () => {
      for (const [eventType, handler] of listeners) {
        source.removeEventListener(eventType, handler)
      }
      source.close()
    }
  }, [enabled, queryClient])
}
