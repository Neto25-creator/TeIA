import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NoteCapturePanel } from '@/components/capture/NoteCapturePanel'
import { ConflictsView } from '@/components/conflicts/ConflictsView'
import { RagAnswerView } from '@/components/panels/RagAnswerView'
import { filterGraphData, INITIAL_GRAPH_FILTERS } from '@/hooks/useGraphFilters'
import type { ConnectionRead, NoteRead } from '@/types/api'

const SAMPLE_NOTES: NoteRead[] = [
  {
    id: 'n1',
    title: 'Evitar ORM em produção',
    content: 'Nunca usar ORM em serviços críticos de produção.',
    summary: 'Posição antiga contra ORM.',
    source_type: 'text',
    source_url: null,
    code_language: null,
    primary_theme: 'Arquitetura & Dados',
    concepts: ['orm', 'sql'],
    status: 'ready',
    error_message: null,
    is_demo: true,
    created_at: '2026-11-01T14:00:00Z',
    updated_at: '2026-11-01T14:00:00Z',
  },
  {
    id: 'n2',
    title: 'Adotar SQLAlchemy ORM',
    content: 'Usar SQLAlchemy 2.0 ORM como padrão.',
    summary: 'Posição nova adotando ORM.',
    source_type: 'code',
    source_url: null,
    code_language: 'python',
    primary_theme: 'Arquitetura & Dados',
    concepts: ['orm', 'sqlalchemy'],
    status: 'ready',
    error_message: null,
    is_demo: true,
    created_at: '2026-11-10T14:00:00Z',
    updated_at: '2026-11-10T14:00:00Z',
  },
  {
    id: 'n3',
    title: 'Guia de busca vetorial',
    content: 'Usar numpy para calcular similaridade de cosseno.',
    summary: 'Busca vetorial em memória.',
    source_type: 'link',
    source_url: 'https://example.com/vetores',
    code_language: null,
    primary_theme: 'Engenharia de IA',
    concepts: ['numpy'],
    status: 'ready',
    error_message: null,
    is_demo: true,
    created_at: '2026-11-12T14:00:00Z',
    updated_at: '2026-11-12T14:00:00Z',
  },
]

const SAMPLE_EDGES: ConnectionRead[] = [
  {
    id: 'c1',
    source_note_id: 'n1',
    target_note_id: 'n2',
    type: 'contradiction',
    confidence: 0.93,
    justification: 'Nota antiga proíbe ORM; nota nova adota SQLAlchemy ORM.',
    origin: 'ai',
    status: 'active',
    created_at: '2026-11-10T15:00:00Z',
  },
  {
    id: 'c2',
    source_note_id: 'n2',
    target_note_id: 'n3',
    type: 'thematic',
    confidence: 0.74,
    justification: 'Ambas tratam de performance no backend.',
    origin: 'ai',
    status: 'active',
    created_at: '2026-11-12T15:00:00Z',
  },
]

describe('filterGraphData', () => {
  it('filtra por tipo de nota, confiança mínima e modo só contradições', () => {
    const byConfidence = filterGraphData(SAMPLE_NOTES, SAMPLE_EDGES, {
      ...INITIAL_GRAPH_FILTERS,
      minConfidence: 0.85,
    })
    expect(byConfidence.edges.map((e) => e.id)).toEqual(['c1'])

    const onlyConflicts = filterGraphData(SAMPLE_NOTES, SAMPLE_EDGES, {
      ...INITIAL_GRAPH_FILTERS,
      onlyContradictions: true,
    })
    expect(onlyConflicts.nodes.map((n) => n.id)).toEqual(['n1', 'n2'])
    expect(onlyConflicts.edges.map((e) => e.id)).toEqual(['c1'])

    const onlyLinks = filterGraphData(SAMPLE_NOTES, SAMPLE_EDGES, {
      ...INITIAL_GRAPH_FILTERS,
      sourceTypes: { text: false, code: false, link: true },
    })
    expect(onlyLinks.nodes.map((n) => n.id)).toEqual(['n3'])
    expect(onlyLinks.edges).toEqual([])
  })
})

describe('ConflictsView (F11)', () => {
  it('exibe contradição comparando Nota A vs Nota B e dispara resoluções F11', () => {
    const onResolve = vi.fn()
    const onInspectNote = vi.fn()
    const notesById = new Map(SAMPLE_NOTES.map((n) => [n.id, n]))

    render(
      <ConflictsView
        conflicts={[SAMPLE_EDGES[0]]}
        notesById={notesById}
        resolvingId={null}
        onResolve={onResolve}
        onInspectNote={onInspectNote}
      />,
    )

    expect(screen.getByText(/Central de Contradições \(1\)/)).toBeInTheDocument()
    expect(screen.getByText(/Nota antiga proíbe ORM/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Mudei de ideia' }))
    expect(onResolve).toHaveBeenCalledWith('c1', 'resolved_evolution')

    fireEvent.click(screen.getByRole('button', { name: 'Contextos diferentes' }))
    expect(onResolve).toHaveBeenCalledWith('c1', 'resolved_context')

    fireEvent.click(screen.getByRole('button', { name: 'Falso alerta' }))
    expect(onResolve).toHaveBeenCalledWith('c1', 'dismissed')
  })
})

describe('RagAnswerView e NoteCapturePanel', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('RagAnswerView consulta /api/query, destaca fontes citadas e exibe alertas de conflito', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          answer: 'Você registrou duas posições conflitantes sobre ORM.',
          found_context: true,
          max_similarity: 0.94,
          cited_notes: [
            {
              id: 'n1',
              title: 'Evitar ORM em produção',
              summary: 'Posição antiga contra ORM.',
              primary_theme: 'Arquitetura & Dados',
              similarity: 0.94,
              is_graph_neighbor: false,
            },
          ],
          conflict_alerts: ['Nota antiga proíbe ORM; nota nova adota SQLAlchemy ORM.'],
          related_conflicts: [],
        }),
      }),
    )

    const onCited = vi.fn()
    const onSelectNote = vi.fn()

    render(
      <RagAnswerView
        initialQuestion="O que eu anotei sobre ORM?"
        onCitedNotesChange={onCited}
        onSelectNote={onSelectNote}
        onOpenConflicts={() => {}}
      />,
    )

    await waitFor(() => {
      expect(
        screen.getByText('Você registrou duas posições conflitantes sobre ORM.'),
      ).toBeInTheDocument()
    })

    expect(onCited).toHaveBeenCalledWith(['n1'])
    expect(screen.getByText(/Contradição aberta relacionada/)).toBeInTheDocument()

    fireEvent.click(screen.getByText('Evitar ORM em produção'))
    expect(onSelectNote).toHaveBeenCalledWith('n1')
  })

  it('NoteCapturePanel avisa conteúdo curto (< 20 chars) e exibe botão Salvar e Conectar', () => {
    const queryClient = new QueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <NoteCapturePanel onCreated={() => {}} />
      </QueryClientProvider>,
    )

    const textarea = screen.getByLabelText('Conteúdo da nota')
    fireEvent.change(textarea, { target: { value: 'nota curta' } })
    expect(screen.getByText(/Menos de 20 caracteres/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Salvar e Conectar/i })).toBeInTheDocument()
  })
})
