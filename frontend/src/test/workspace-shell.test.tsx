import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ConceptChip } from '@/components/common/ConceptChip'
import {
  ConnectionTypeIndicator,
  StatusIndicator,
} from '@/components/common/StatusIndicator'
import { WorkspaceShell } from '@/components/layout/WorkspaceShell'
import { useGraphEvents } from '@/hooks/useGraphEvents'
import type { SSEEventPayload } from '@/types/api'

class FakeEventSource {
  static instances: FakeEventSource[] = []
  readonly url: string
  private listeners = new Map<string, Set<EventListener>>()
  closed = false

  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }

  addEventListener(type: string, listener: EventListener) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set())
    }
    this.listeners.get(type)!.add(listener)
  }

  removeEventListener(type: string, listener: EventListener) {
    this.listeners.get(type)?.delete(listener)
  }

  emit(type: string, data: Record<string, unknown>) {
    const evt = new MessageEvent(type, { data: JSON.stringify(data) })
    for (const listener of this.listeners.get(type) ?? []) {
      listener(evt)
    }
  }

  close() {
    this.closed = true
  }
}

describe('Componentes comuns e WorkspaceShell', () => {
  afterEach(() => {
    FakeEventSource.instances = []
    vi.restoreAllMocks()
  })

  it('renderiza StatusIndicator, ConnectionTypeIndicator e ConceptChip planos', () => {
    render(
      <div>
        <StatusIndicator status="ready" />
        <StatusIndicator status="processing" />
        <ConnectionTypeIndicator type="contradiction" />
        <ConceptChip label="sqlalchemy" />
      </div>,
    )

    expect(screen.getByText('Conectada')).toBeInTheDocument()
    expect(screen.getByText('Analisando…')).toBeInTheDocument()
    expect(screen.getByText('Contradição')).toBeInTheDocument()
    expect(screen.getByText('#sqlalchemy')).toBeInTheDocument()
  })

  it('renderiza WorkspaceShell com barra superior, badge Demo, tabs e palco', () => {
    render(
      <WorkspaceShell
        activeView="graph"
        onViewChange={() => {}}
        theme="dark"
        onToggleTheme={() => {}}
        stats={{
          total_notes: 15,
          total_connections: 14,
          open_conflicts: 2,
          is_demo_active: true,
        }}
        notes={[]}
        themes={[]}
        onSelectNote={() => {}}
        onSelectTheme={() => {}}
        onAskMemory={() => {}}
        onOpenNewNote={() => {}}
        onExport={() => {}}
        onRequestResetDemo={() => {}}
        panelOpen={false}
        onClosePanel={() => {}}
        stageContent={<div>Palco de teste</div>}
      />,
    )

    expect(screen.getByText('Mapa Mental Vivo')).toBeInTheDocument()
    expect(screen.getAllByText('Demo').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Nova nota/i })).toBeInTheDocument()
    expect(screen.getByText('Palco de teste')).toBeInTheDocument()

    // Digita no campo de busca e clica fora: deve recolher e limpar a busca
    const searchInput = screen.getByRole('combobox', {
      name: /Buscar notas, temas ou perguntar à memória/i,
    }) as HTMLInputElement
    fireEvent.focus(searchInput)
    fireEvent.change(searchInput, { target: { value: 'ORM' } })
    expect(searchInput.value).toBe('ORM')

    fireEvent.pointerDown(screen.getByText('Palco de teste'))
    expect(searchInput.value).toBe('')
  })

  it('useGraphEvents invalida cache do TanStack Query ao receber evento SSE note.processed', () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const queryClient = new QueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const received: SSEEventPayload[] = []

    function Harness() {
      useGraphEvents((evt) => received.push(evt))
      return null
    }

    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <Harness />
      </QueryClientProvider>,
    )

    expect(FakeEventSource.instances).toHaveLength(1)
    act(() => {
      FakeEventSource.instances[0].emit('note.processed', {
        note_id: 'note-1',
        connections_created: 2,
      })
    })

    expect(received).toHaveLength(1)
    expect(received[0].type).toBe('note.processed')
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['graph'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['note', 'note-1'] })

    unmount()
    expect(FakeEventSource.instances[0].closed).toBe(true)
  })
})
