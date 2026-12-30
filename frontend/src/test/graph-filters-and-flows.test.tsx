import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NoteCapturePanel } from '@/components/capture/NoteCapturePanel'
import { ConflictsView } from '@/components/conflicts/ConflictsView'
import { NotesListView } from '@/components/list/NotesListView'
import {
  computeThemeIslandLayout,
  pickBestHandles,
  resolveNonOverlappingLayout,
} from '@/components/graph/mindmapLayout'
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

describe('computeThemeIslandLayout e pickBestHandles', () => {
  it('organiza nós em constelações atmosféricas sem sobreposição e com hierarquia por grau', () => {
    const layout = computeThemeIslandLayout(SAMPLE_NOTES, 'dark', SAMPLE_EDGES)

    expect(layout.islands).toHaveLength(2)
    expect(layout.islands[0].themeName).toBe('Arquitetura & Dados')
    expect(layout.islands[0].noteCount).toBe(2)
    expect(layout.islands[1].themeName).toBe('Engenharia de IA')
    expect(layout.islands[1].noteCount).toBe(1)

    // n2 tem 2 conexões (standard), n3 é link com 1 conexão (compact), cada card fica dentro da ilha pai
    expect(layout.cards.get('n2')?.degree).toBe(2)
    expect(layout.cards.get('n3')?.tier).toBe('compact')
    for (const card of layout.cards.values()) {
      const parent = layout.islands.find((i) => i.id === card.islandId)
      expect(parent).toBeDefined()
      expect(card.relX).toBeGreaterThanOrEqual(16)
      expect(card.relY).toBeGreaterThanOrEqual(40)
      expect(card.relX + card.width).toBeLessThanOrEqual(parent!.width)
      expect(card.relY + card.height).toBeLessThanOrEqual(parent!.height)
    }

    // Garante que nenhum par de nós se sobrepõe considerando suas dimensões reais
    const boxes = [...layout.cards.values()]
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i]
        const b = boxes[j]
        const overlapX = a.x < b.x + b.width && a.x + a.width > b.x
        const overlapY = a.y < b.y + b.height && a.y + a.height > b.y
        expect(overlapX && overlapY).toBe(false)
      }
    }

    // Escolhe handles laterais para cards lado a lado e verticais para cards empilhados
    expect(pickBestHandles({ x: 0, y: 0 }, { x: 300, y: 20 })).toEqual({
      sourceHandle: 's-right',
      targetHandle: 't-left',
    })
    expect(pickBestHandles({ x: 0, y: 0 }, { x: 10, y: 250 })).toEqual({
      sourceHandle: 's-bottom',
      targetHandle: 't-top',
    })
  })

  it('garante que nova ilha e novo card nunca nascem por cima de ilhas ou cards já arrastados', () => {
    const withNewNotes: NoteRead[] = [
      ...SAMPLE_NOTES,
      {
        ...SAMPLE_NOTES[0],
        id: 'n4',
        title: 'Nova nota na mesma ilha',
        primary_theme: 'Arquitetura & Dados',
      },
      {
        ...SAMPLE_NOTES[2],
        id: 'n5',
        title: 'Nota em tema totalmente novo',
        primary_theme: 'Observabilidade',
      },
    ]

    const base = computeThemeIslandLayout(withNewNotes, 'dark', SAMPLE_EDGES)
    const newIslandDefault = base.islands.find((i) => i.themeName === 'Observabilidade')!
    const newCardDefault = base.cards.get('n4')!

    // Simula usuário arrastando ilha existente exatamente para onde a nova ilha nasceria
    // e arrastando n1 exatamente para o slot onde n4 nasceria
    const resolved = resolveNonOverlappingLayout(
      base,
      { 'island:Arquitetura & Dados': { x: newIslandDefault.x, y: newIslandDefault.y } },
      { n1: { x: newCardDefault.relX, y: newCardDefault.relY } },
    )

    // Nenhuma ilha pode sobrepor outra ilha
    for (let i = 0; i < resolved.islands.length; i += 1) {
      for (let j = i + 1; j < resolved.islands.length; j += 1) {
        const a = resolved.islands[i]
        const b = resolved.islands[j]
        const overlapX = a.x < b.x + b.width && a.x + a.width > b.x
        const overlapY = a.y < b.y + b.height && a.y + a.height > b.y
        expect(overlapX && overlapY).toBe(false)
      }
    }

    // Nenhum card pode sobrepor outro card (nem dentro da mesma ilha)
    const cards = [...resolved.cards.values()]
    for (let i = 0; i < cards.length; i += 1) {
      for (let j = i + 1; j < cards.length; j += 1) {
        const a = cards[i]
        const b = cards[j]
        const overlapX = a.x < b.x + b.width && a.x + a.width > b.x
        const overlapY = a.y < b.y + b.height && a.y + a.height > b.y
        expect(overlapX && overlapY).toBe(false)
      }
    }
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

    expect(screen.getByRole('heading', { name: 'Conflitos' })).toBeInTheDocument()
    expect(screen.getByText(/Nota antiga proíbe ORM/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Seguir com Opção A' }))
    expect(onResolve).toHaveBeenCalledWith('c1', 'resolved_evolution', 'n1')

    fireEvent.click(screen.getByRole('button', { name: 'Seguir com Opção B' }))
    expect(onResolve).toHaveBeenCalledWith('c1', 'resolved_evolution', 'n2')

    fireEvent.click(screen.getByRole('button', { name: 'Contextos diferentes' }))
    expect(onResolve).toHaveBeenCalledWith('c1', 'resolved_context')

    fireEvent.click(screen.getByRole('button', { name: 'Falso alerta' }))
    expect(onResolve).toHaveBeenCalledWith('c1', 'dismissed')
  })

  it('pede ajuda da IA no conflito e destaca a opção recomendada', async () => {
    const onRequestAdvice = vi.fn().mockResolvedValue({
      connection_id: 'c1',
      recommended_option: 'B',
      recommended_note_id: 'n2',
      reasoning: 'Adotar SQLAlchemy 2.0 combina melhor com a portabilidade do projeto.',
      tradeoffs: 'Requer atenção a consultas N+1.',
      supporting_notes: [{ id: 'n3', title: 'Guia de busca vetorial', primary_theme: 'Engenharia de IA' }],
    })
    const notesById = new Map(SAMPLE_NOTES.map((n) => [n.id, n]))

    render(
      <ConflictsView
        conflicts={[SAMPLE_EDGES[0]]}
        notesById={notesById}
        resolvingId={null}
        onResolve={() => {}}
        onInspectNote={() => {}}
        onRequestAdvice={onRequestAdvice}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Pedir ajuda da IA' }))

    expect(onRequestAdvice).toHaveBeenCalledWith('c1')
    expect(await screen.findByText(/Melhor caminho: Opção B/i)).toBeInTheDocument()
    expect(screen.getByText('Recomendada pela IA')).toBeInTheDocument()
    expect(screen.getByText(/Requer atenção a consultas N\+1/i)).toBeInTheDocument()
  })
})

describe('NotesListView minimalista', () => {
  it('agrupa por tema, alterna abas, omite ruído (TEXT/Conectada) e abre nota ao clicar', () => {
    const onSelectNote = vi.fn()
    render(
      <NotesListView
        notes={SAMPLE_NOTES}
        edges={SAMPLE_EDGES}
        conflictedNodeIds={new Set(['n1', 'n2'])}
        theme="dark"
        selectedNoteId={null}
        activeThemeFilter={null}
        onClearThemeFilter={() => {}}
        onSelectNote={onSelectNote}
      />,
    )

    expect(screen.getByRole('tab', { name: 'Por tema' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Arquitetura & Dados')).toBeInTheDocument()
    expect(screen.getByText('Engenharia de IA')).toBeInTheDocument()
    expect(screen.getByText('2 elos')).toBeInTheDocument()
    expect(screen.queryByText('Conectada')).not.toBeInTheDocument()
    expect(screen.queryByText(/^text$/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Mais conectadas' }))
    expect(screen.getByRole('tab', { name: 'Mais conectadas' })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    fireEvent.click(screen.getByText(/Adotar SQLAlchemy/i))
    expect(onSelectNote).toHaveBeenCalledWith('n2')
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
