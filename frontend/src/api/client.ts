import type {
  ConflictAdviceResponse,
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
  UserAiSettingsRead,
  UserAiSettingsUpdate,
  WorkspaceClearResponse,
} from '@/types/api'

export type AiProviderId = 'gemini' | 'openai' | 'claude' | 'deepseek'

export interface ByokConfig {
  provider: AiProviderId
  apiKey: string
}

export const BYOK_STORAGE_KEY = 'mmv:byok-gemini-key'
export const BYOK_CONFIG_STORAGE_KEY = 'mmv:byok-ai-config'

const VALID_PROVIDERS: readonly AiProviderId[] = ['gemini', 'openai', 'claude', 'deepseek']

export function isAiProviderId(value: unknown): value is AiProviderId {
  return typeof value === 'string' && VALID_PROVIDERS.includes(value as AiProviderId)
}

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

export function getStoredByokConfig(): ByokConfig | null {
  try {
    const raw = sessionStorage.getItem(BYOK_CONFIG_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { provider?: unknown; apiKey?: unknown }
      const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : ''
      if (apiKey && isAiProviderId(parsed.provider)) {
        return { provider: parsed.provider, apiKey }
      }
    }
    // Retrocompatibilidade com sessões antigas salvas na chave legada
    const legacy = sessionStorage.getItem(BYOK_STORAGE_KEY)?.trim()
    if (legacy) {
      return { provider: 'gemini', apiKey: legacy }
    }
    return null
  } catch {
    return null
  }
}

export function setStoredByokConfig(config: ByokConfig | null): void {
  try {
    const trimmed = config?.apiKey?.trim()
    if (!config || !trimmed) {
      sessionStorage.removeItem(BYOK_CONFIG_STORAGE_KEY)
      sessionStorage.removeItem(BYOK_STORAGE_KEY)
      return
    }
    sessionStorage.setItem(
      BYOK_CONFIG_STORAGE_KEY,
      JSON.stringify({ provider: config.provider, apiKey: trimmed }),
    )
    if (config.provider === 'gemini') {
      sessionStorage.setItem(BYOK_STORAGE_KEY, trimmed)
    } else {
      sessionStorage.removeItem(BYOK_STORAGE_KEY)
    }
  } catch {
    // Ambientes restritos sem sessionStorage ignoram silenciosamente.
  }
}

export function getStoredByokKey(): string | null {
  return getStoredByokConfig()?.apiKey ?? null
}

export function setStoredByokKey(key: string | null): void {
  const trimmed = key?.trim()
  if (!trimmed) {
    setStoredByokConfig(null)
  } else {
    setStoredByokConfig({ provider: 'gemini', apiKey: trimmed })
  }
}

export type AuthTokenProvider = () => Promise<string | null>

let authTokenProvider: AuthTokenProvider | null = null

export function setAuthTokenProvider(provider: AuthTokenProvider | null): void {
  authTokenProvider = provider
}

async function resolveAuthHeader(): Promise<string | null> {
  if (!authTokenProvider) return null
  try {
    const token = await authTokenProvider()
    return token && token.trim() ? `Bearer ${token.trim()}` : null
  } catch {
    return null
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

  if (!headers.has('Authorization')) {
    const authHeader = await resolveAuthHeader()
    if (authHeader) {
      headers.set('Authorization', authHeader)
    }
  }

  const byok = getStoredByokConfig()
  if (byok) {
    headers.set('X-AI-Provider', byok.provider)
    headers.set('X-AI-Api-Key', byok.apiKey)
    if (byok.provider === 'gemini') {
      headers.set('X-Gemini-Api-Key', byok.apiKey)
    }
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

  adviseConflict: (connectionId: string) =>
    apiRequest<ConflictAdviceResponse>(
      `/api/connections/${encodeURIComponent(connectionId)}/advise`,
      { method: 'POST' },
    ),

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

  clearWorkspace: () =>
    apiRequest<WorkspaceClearResponse>('/api/workspace/clear', {
      method: 'POST',
    }),

  getAiSettings: (signal?: AbortSignal) =>
    apiRequest<UserAiSettingsRead>('/api/settings/ai', { signal }),

  saveAiSettings: (payload: UserAiSettingsUpdate) =>
    apiRequest<UserAiSettingsRead>('/api/settings/ai', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteAiSettings: () =>
    apiRequest<void>('/api/settings/ai', {
      method: 'DELETE',
    }),

  getExportUrl: (format: 'json' | 'markdown') =>
    `${getApiBaseUrl()}/api/export?format=${format}`,

  downloadExport: async (format: 'json' | 'markdown') => {
    const headers = new Headers({
      Accept: format === 'markdown' ? 'text/markdown' : 'application/json',
    })
    const authHeader = await resolveAuthHeader()
    if (authHeader) {
      headers.set('Authorization', authHeader)
    }
    const response = await fetch(`${getApiBaseUrl()}/api/export?format=${format}`, { headers })
    if (!response.ok) {
      throw new ApiError(response.status, `Falha ao exportar (${response.status}).`)
    }
    const blob = await response.blob()
    const blobUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = blobUrl
    anchor.download = format === 'markdown' ? 'trama.md' : 'trama.json'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
  },

  getEventsUrl: () => `${getApiBaseUrl()}/api/events`,
}
