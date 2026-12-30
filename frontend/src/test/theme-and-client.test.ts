import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ApiError,
  apiClient,
  BYOK_CONFIG_STORAGE_KEY,
  BYOK_STORAGE_KEY,
  getStoredByokConfig,
  getStoredByokKey,
  setAuthTokenProvider,
  setStoredByokConfig,
  setStoredByokKey,
} from '@/api/client'
import { getDesktopLayoutDensity } from '@/hooks/useDesktopControlSize'
import { useTheme } from '@/hooks/useTheme'

describe('getDesktopLayoutDensity', () => {
  it('usa controles nativos md (40px) em notebooks e lg (48px) em monitores >= 1680px', () => {
    expect(getDesktopLayoutDensity(1920)).toEqual({ controlSize: 'lg', isCompactDesktop: false })
    expect(getDesktopLayoutDensity(1680)).toEqual({ controlSize: 'lg', isCompactDesktop: false })
    expect(getDesktopLayoutDensity(1440)).toEqual({ controlSize: 'md', isCompactDesktop: false })
    expect(getDesktopLayoutDensity(1366)).toEqual({ controlSize: 'md', isCompactDesktop: false })
    expect(getDesktopLayoutDensity(1280)).toEqual({ controlSize: 'md', isCompactDesktop: false })
    expect(getDesktopLayoutDensity(1024)).toEqual({ controlSize: 'md', isCompactDesktop: true })
  })
})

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
    setAuthTokenProvider(null)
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
    expect(headers.get('X-AI-Provider')).toBe('gemini')
    expect(headers.get('X-AI-Api-Key')).toBe('minha-chave-teste')
    expect(headers.get('X-Gemini-Api-Key')).toBe('minha-chave-teste')

    // Ao conectar Claude, envia X-AI-Provider=claude e X-AI-Api-Key sem X-Gemini-Api-Key
    setStoredByokConfig({ provider: 'claude', apiKey: 'sk-ant-sessao' })
    expect(getStoredByokConfig()).toEqual({ provider: 'claude', apiKey: 'sk-ant-sessao' })
    expect(sessionStorage.getItem(BYOK_CONFIG_STORAGE_KEY)).toContain('claude')

    await apiClient.getHealth()
    const [, claudeInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    const claudeHeaders = new Headers(claudeInit.headers)
    expect(claudeHeaders.get('X-AI-Provider')).toBe('claude')
    expect(claudeHeaders.get('X-AI-Api-Key')).toBe('sk-ant-sessao')
    expect(claudeHeaders.get('X-Gemini-Api-Key')).toBeNull()

    setStoredByokKey(null)
    expect(getStoredByokKey()).toBeNull()
    expect(getStoredByokConfig()).toBeNull()
  })

  it('anexa Authorization Bearer quando há token Firebase ativo', async () => {
    setAuthTokenProvider(async () => 'firebase-id-token-xyz')

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'ok',
        database: 'ok',
        version: '0.1.0',
        notes_count: 0,
        open_conflicts: 0,
        demo_active: false,
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await apiClient.getHealth()
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = new Headers(init.headers)
    expect(headers.get('Authorization')).toBe('Bearer firebase-id-token-xyz')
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
