import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ApiError,
  apiClient,
  BYOK_STORAGE_KEY,
  getStoredByokKey,
  setStoredByokKey,
} from '@/api/client'
import { useTheme } from '@/hooks/useTheme'

describe('useTheme', () => {
  afterEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('inicia no tema escuro por padrão e alterna para claro salvando em localStorage', () => {
    const { result } = renderHook(() => useTheme())

    expect(result.current.theme).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')

    act(() => {
      result.current.toggleTheme()
    })

    expect(result.current.theme).toBe('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem('mmv:theme')).toBe('light')
  })
})

describe('apiClient e BYOK em sessionStorage', () => {
  afterEach(() => {
    sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it('envia X-Gemini-Api-Key apenas quando salva em sessionStorage', async () => {
    setStoredByokKey('minha-chave-teste')
    expect(getStoredByokKey()).toBe('minha-chave-teste')
    expect(sessionStorage.getItem(BYOK_STORAGE_KEY)).toBe('minha-chave-teste')

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'ok',
        database: 'ok',
        version: '0.1.0',
        notes_count: 15,
        open_conflicts: 2,
        demo_active: true,
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const health = await apiClient.getHealth()
    expect(health.notes_count).toBe(15)

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = new Headers(init.headers)
    expect(headers.get('X-Gemini-Api-Key')).toBe('minha-chave-teste')

    setStoredByokKey(null)
    expect(getStoredByokKey()).toBeNull()
  })

  it('lança ApiError com status e detail legível em respostas de erro', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ detail: 'URL bloqueada por proteção anti-SSRF' }),
      }),
    )

    await expect(
      apiClient.createNote({
        source_type: 'link',
        source_url: 'http://127.0.0.1/admin',
      }),
    ).rejects.toEqual(
      expect.objectContaining({
        name: 'ApiError',
        status: 400,
        detail: 'URL bloqueada por proteção anti-SSRF',
      }) satisfies Partial<ApiError>,
    )
  })
})
