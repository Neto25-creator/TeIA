import type {
  ConnectionRead,
  ConnectionUpdatePayload,
  DemoResetResponse,
  GraphResponse,
  HealthResponse,
  NoteCreatePayload,
  NoteDetail,
  NoteRead,
  NoteUpdatePayload,
  QueryResponse,
  SourceType,
} from '@/types/api'

export const BYOK_STORAGE_KEY = 'mmv:byok-gemini-key'

export class ApiError extends Error {
  readonly status: number
  readonly detail: string

  constructor(status: number, detail: string) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL?.trim()
  if (!configured) return ''
  return configured.replace(/\/+$/, '')
}

export function getStoredByokKey(): string | null {
  try {
    const key = sessionStorage.getItem(BYOK_STORAGE_KEY)?.trim()
    return key || null
  } catch {
    return null
  }
}

export function setStoredByokKey(key: string | null): void {
  try {
    const trimmed = key?.trim()
    if (!trimmed) {
      sessionStorage.removeItem(BYOK_STORAGE_KEY)
    } else {
      sessionStorage.setItem(BYOK_STORAGE_KEY, trimmed)
    }
  } catch {
    // Ambientes restritos sem sessionStorage ignoram silenciosamente.
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const byok = getStoredByokKey()
  if (byok) {
    headers.set('X-Gemini-Api-Key', byok)
  }

  const url = `${getApiBaseUrl()}${path}`
  const response = await fetch(url, { ...init, headers })

  if (!response.ok) {
    let detail = `Erro HTTP ${response.status}`
    try {
      const data = (await response.json()) as { detail?: unknown }
      if (typeof data.detail === 'string') {
        detail = data.detail
      } else if (Array.isArray(data.detail) && data.detail.length > 0) {
        const first = data.detail[0] as { msg?: string }
        if (first?.msg) detail = first.msg
      }
    } catch {
      // Usa mensagem padrão quando corpo não é JSON.
    }
    throw new ApiError(response.status, detail)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export const apiClient = {
  getHealth: (signal?: AbortSignal) =>
    apiRequest<HealthResponse>('/api/health', { signal }),

  getGraph: (includeResolved = false, signal?: AbortSignal) =>
    apiRequest<GraphResponse>(
      `/api/graph?include_resolved=${includeResolved ? 'true' : 'false'}`,
      { signal },
    ),

  listNotes: (
    params: {
      source_type?: SourceType
      theme?: string
      has_contradiction?: boolean
      q?: string
    } = {},
    signal?: AbortSignal,
  ) => {
    const search = new URLSearchParams()
    if (params.source_type) search.set('source_type', params.source_type)
    if (params.theme) search.set('theme', params.theme)
    if (params.has_contradiction !== undefined) {
      search.set('has_contradiction', String(params.has_contradiction))
    }
    if (params.q) search.set('q', params.q)
    const qs = search.toString()
    return apiRequest<NoteRead[]>(`/api/notes${qs ? `?${qs}` : ''}`, { signal })
  },

  getNoteDetail: (noteId: string, signal?: AbortSignal) =>
    apiRequest<NoteDetail>(`/api/notes/${encodeURIComponent(noteId)}`, { signal }),

  createNote: (payload: NoteCreatePayload) =>
    apiRequest<NoteRead>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateNote: (noteId: string, payload: NoteUpdatePayload) =>
    apiRequest<NoteRead>(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteNote: (noteId: string) =>
    apiRequest<void>(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: 'DELETE',
    }),

  reprocessNote: (noteId: string) =>
    apiRequest<NoteRead>(`/api/notes/${encodeURIComponent(noteId)}/reprocess`, {
      method: 'POST',
    }),

  updateConnection: (connectionId: string, payload: ConnectionUpdatePayload) =>
    apiRequest<ConnectionRead>(`/api/connections/${encodeURIComponent(connectionId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteConnection: (connectionId: string) =>
    apiRequest<void>(`/api/connections/${encodeURIComponent(connectionId)}`, {
      method: 'DELETE',
    }),

  queryMemory: (question: string, signal?: AbortSignal) =>
    apiRequest<QueryResponse>('/api/query', {
      method: 'POST',
      body: JSON.stringify({ question }),
      signal,
    }),

  resetDemo: () =>
    apiRequest<DemoResetResponse>('/api/demo/reset', {
      method: 'POST',
    }),

  getExportUrl: (format: 'json' | 'markdown') =>
    `${getApiBaseUrl()}/api/export?format=${format}`,

  getEventsUrl: () => `${getApiBaseUrl()}/api/events`,
}
