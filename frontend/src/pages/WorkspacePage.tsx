import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'

import { apiClient, getStoredByokKey, setStoredByokKey } from '@/api/client'
import { NoteCapturePanel } from '@/components/capture/NoteCapturePanel'
import { ConceptChip } from '@/components/common/ConceptChip'
import { StatusIndicator } from '@/components/common/StatusIndicator'
import { ConflictsView } from '@/components/conflicts/ConflictsView'
import { WorkspaceShell, type WorkspaceView } from '@/components/layout/WorkspaceShell'
import { GlassButton, GlassSlideToConfirm } from '@/components/liquid-glass'
import {
  createConfirm,
  createDialogController,
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { toast } from '@/components/liquid-glass/glass-toast'

const KnowledgeGraphCanvas = lazy(() =>
  import('@/components/graph/KnowledgeGraphCanvas').then((m) => ({
    default: m.KnowledgeGraphCanvas,
  })),
)
import { NoteInspectorPanel } from '@/components/panels/NoteInspectorPanel'
import { RagAnswerView } from '@/components/panels/RagAnswerView'
import {
  useDeleteConnectionMutation,
  useDeleteNoteMutation,
  useGraphQuery,
  useHealthQuery,
  useResetDemoMutation,
  useUpdateConnectionMutation,
} from '@/hooks/useGraphData'
import { useGraphEvents } from '@/hooks/useGraphEvents'
import { useGraphFilters } from '@/hooks/useGraphFilters'
import { useTheme } from '@/hooks/useTheme'
import type {
  ConflictResolution,
  ConnectionRead,
  NoteDetail,
  SSEEventPayload,
} from '@/types/api'

type PanelMode =
  | { kind: 'closed' }
  | { kind: 'inspector'; noteId: string }
  | { kind: 'capture' }
  | { kind: 'rag'; question: string }

export function WorkspacePage() {
  const { theme, toggleTheme } = useTheme()
  const [activeView, setActiveView] = useState<WorkspaceView>('graph')
  const [panel, setPanel] = useState<PanelMode>({ kind: 'closed' })
  const [selectedEdge, setSelectedEdge] = useState<ConnectionRead | null>(null)
  const [highlightedNoteIds, setHighlightedNoteIds] = useState<Set<string>>(() => new Set())
  const [pendingDeleteNote, setPendingDeleteNote] = useState<NoteDetail | null>(null)
  const [resolvingConflictId, setResolvingConflictId] = useState<string | null>(null)
  const [slowWakeup, setSlowWakeup] = useState(false)
  const [byokInput, setByokInput] = useState('')
  const [byokActive, setByokActive] = useState(() => Boolean(getStoredByokKey()))

  // Controllers de diálogo (Apple HIG exclusão + SlideToConfirm Demo + BYOK sessionStorage)
  const deleteConfirmRef = useRef(createConfirm())
  const demoDialogRef = useRef(createDialogController())
  const byokDialogRef = useRef(createDialogController())

  const healthQuery = useHealthQuery()
  const graphQuery = useGraphQuery()
  const deleteNoteMutation = useDeleteNoteMutation()
  const updateConnMutation = useUpdateConnectionMutation()
  const deleteConnMutation = useDeleteConnectionMutation()
  const resetDemoMutation = useResetDemoMutation()

  const graph = graphQuery.data
  const notes = graph?.nodes ?? []
  const edges = graph?.edges ?? []
  const themes = graph?.themes ?? []
  const stats = graph?.stats ?? {
    total_notes: 0,
    total_connections: 0,
    open_conflicts: 0,
    is_demo_active: false,
  }

  const {
    filters,
    filtered,
    toggleSourceType,
    toggleConnectionType,
    setColorBy,
    setMinConfidence,
    setShowLabels,
    setOnlyContradictions,
    setThemeFilter,
  } = useGraphFilters(notes, edges)

  const notesById = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes])

  const openConflicts = useMemo(
    () => edges.filter((e) => e.type === 'contradiction' && e.status === 'active'),
    [edges],
  )

  // Aviso elegante de Cold Start caso a API demore > 3s (Plano 06 Seção 5)
  useEffect(() => {
    if (!healthQuery.isPending) {
      setSlowWakeup(false)
      return
    }
    const timer = window.setTimeout(() => setSlowWakeup(true), 3000)
    return () => window.clearTimeout(timer)
  }, [healthQuery.isPending])

  // Escape fecha painel lateral ou card de aresta selecionada
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (selectedEdge) {
        setSelectedEdge(null)
      } else if (panel.kind !== 'closed') {
        setPanel({ kind: 'closed' })
        setHighlightedNoteIds(new Set())
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [panel.kind, selectedEdge])

  const handleSseEvent = useCallback((event: SSEEventPayload) => {
    if (event.type === 'note.processed') {
      const contradictions = Number(event.data.contradictions_created ?? 0)
      const connections = Number(event.data.connections_created ?? 0)
      const noteId = typeof event.data.note_id === 'string' ? event.data.note_id : null

      if (contradictions > 0) {
        toast.warning('Contradição detectada', {
          description: 'A nota analisada entrou em conflito com um registro anterior.',
          action: {
            label: 'Ver',
            onAction: () => setActiveView('conflicts'),
          },
        })
      } else {
        toast.success(
          connections > 0
            ? `Nota conectada a ${connections} ${connections === 1 ? 'ideia' : 'ideias'}`
            : 'Nota analisada',
          {
            description: 'Resumo e conceitos extraídos com sucesso.',
            action: noteId
              ? {
                  label: 'Abrir',
                  onAction: () => {
                    setActiveView('graph')
                    setPanel({ kind: 'inspector', noteId })
                  },
                }
              : undefined,
          },
        )
      }
    } else if (event.type === 'note.retrying') {
      toast.info('Aguardando nova tentativa', {
        description: 'Limite temporário da IA — sua nota está salva e será retomada.',
      })
    } else if (event.type === 'note.failed') {
      toast.error('Falha ao analisar nota', {
        description: 'O registro permanece salvo e pode ser reprocessado no inspetor.',
      })
    }
  }, [])

  useGraphEvents(handleSseEvent)

  const handleCitedNotesChange = useCallback((noteIds: string[]) => {
    setHighlightedNoteIds(new Set(noteIds))
  }, [])

  const handleSelectNote = useCallback((noteId: string) => {
    setSelectedEdge(null)
    setPanel({ kind: 'inspector', noteId })
  }, [])

  const handleRequestDeleteNote = useCallback(
    async (note: NoteDetail) => {
      setPendingDeleteNote(note)
      const confirmed = await deleteConfirmRef.current()
      if (!confirmed) {
        setPendingDeleteNote(null)
        return
      }
      try {
        await deleteNoteMutation.mutateAsync(note.id)
        setPanel({ kind: 'closed' })
        setSelectedEdge(null)
        toast.success('Nota excluída', {
          description: 'As conexões associadas foram removidas em cascata.',
        })
      } catch (err) {
        toast.error('Erro ao excluir nota', {
          description: err instanceof Error ? err.message : 'Tente novamente.',
        })
      } finally {
        setPendingDeleteNote(null)
      }
    },
    [deleteNoteMutation],
  )

  const handleConfirmEdge = useCallback(
    (connectionId: string) => {
      updateConnMutation.mutate(
        { connectionId, payload: { confirm: true } },
        {
          onSuccess: (updated) => {
            setSelectedEdge(updated)
            toast.success('Conexão confirmada')
          },
        },
      )
    },
    [updateConnMutation],
  )

  const handleDeleteEdge = useCallback(
    (connectionId: string) => {
      deleteConnMutation.mutate(connectionId, {
        onSuccess: () => {
          setSelectedEdge(null)
          toast.info('Conexão removida', {
            description: 'Este par foi registrado em rejeições e não voltará automaticamente.',
          })
        },
      })
    },
    [deleteConnMutation],
  )

  const handleResolveConflict = useCallback(
    (connectionId: string, resolution: ConflictResolution) => {
      setResolvingConflictId(connectionId)
      updateConnMutation.mutate(
        { connectionId, payload: { resolution } },
        {
          onSuccess: () => {
            const labels: Record<ConflictResolution, string> = {
              resolved_evolution: 'Convertida em relação de Evolução.',
              resolved_context: 'Marcada como válida em contextos diferentes.',
              dismissed: 'Falso alerta descartado e bloqueado contra recorrência.',
            }
            toast.success('Contradição resolvida', { description: labels[resolution] })
          },
          onError: (err) => {
            toast.error('Falha ao resolver contradição', {
              description: err instanceof Error ? err.message : 'Tente novamente.',
            })
          },
          onSettled: () => setResolvingConflictId(null),
        },
      )
    },
    [updateConnMutation],
  )

  const handleConfirmDemoReset = useCallback(async () => {
    const res = await resetDemoMutation.mutateAsync()
    setSelectedEdge(null)
    setPanel({ kind: 'closed' })
    setHighlightedNoteIds(new Set())
    setThemeFilter(null)
    toast.success('Modo Demo restaurado', {
      description: `${res.notes_created} notas e ${res.contradictions_count} contradições prontas.`,
    })
    window.setTimeout(() => demoDialogRef.current.close(), 600)
  }, [resetDemoMutation, setThemeFilter])

  const handleExport = (format: 'json' | 'markdown') => {
    window.open(apiClient.getExportUrl(format), '_blank', 'noopener,noreferrer')
  }

  const panelTitle =
    panel.kind === 'inspector'
      ? 'Inspetor de Nota'
      : panel.kind === 'capture'
        ? 'Nova Nota'
        : panel.kind === 'rag'
          ? 'Síntese da Memória'
          : undefined

  const inspectedNoteId = panel.kind === 'inspector' ? panel.noteId : null

  const renderPanelContent = () => {
    if (panel.kind === 'inspector') {
      return (
        <NoteInspectorPanel
          noteId={panel.noteId}
          onNavigateToNote={handleSelectNote}
          onSelectTheme={(themeName) => {
            setThemeFilter(themeName)
            setActiveView('graph')
          }}
          onRequestDeleteNote={(note) => void handleRequestDeleteNote(note)}
          onOpenConflicts={() => setActiveView('conflicts')}
        />
      )
    }

    if (panel.kind === 'capture') {
      return (
        <NoteCapturePanel
          onCreated={(created) => {
            setActiveView('graph')
            setPanel({ kind: 'inspector', noteId: created.id })
          }}
        />
      )
    }

    if (panel.kind === 'rag') {
      return (
        <RagAnswerView
          initialQuestion={panel.question}
          onCitedNotesChange={handleCitedNotesChange}
          onSelectNote={(noteId) => {
            setActiveView('graph')
            setPanel({ kind: 'inspector', noteId })
          }}
          onOpenConflicts={() => setActiveView('conflicts')}
        />
      )
    }

    return null
  }

  const renderStage = () => {
    if (slowWakeup && healthQuery.isPending) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="font-display text-title text-foreground">
            Acordando o servidor gratuito de demonstração…
          </p>
          <p className="max-w-md text-body-sm text-muted-foreground">
            Aguarde alguns segundos enquanto a base de conhecimento é carregada.
          </p>
        </div>
      )
    }

    if (graphQuery.isError) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="font-display text-title text-foreground">
            Backend offline ou inacessível
          </p>
          <p className="max-w-md text-body-sm text-muted-foreground">
            Inicie o servidor FastAPI em <code className="font-mono">backend/</code> e tente
            novamente.
          </p>
          <GlassButton
            size="md"
            material="tinted"
            className="bg-brand text-white"
            onClick={() => void graphQuery.refetch()}
          >
            Tentar novamente
          </GlassButton>
        </div>
      )
    }

    // Estado vazio da base (Plano 05 Seção 5)
    if (!graphQuery.isPending && notes.length === 0) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
          <h1 className="font-display text-title text-foreground">
            Sua memória viva está vazia
          </h1>
          <p className="max-w-md text-body-sm text-muted-foreground">
            Registre sua primeira ideia sem precisar organizar pastas, ou carregue o Modo Demo com
            15 notas e 2 contradições reais.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-brand text-white"
              onClick={() => setPanel({ kind: 'capture' })}
            >
              Criar primeira nota
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              className="bg-surface text-foreground"
              onClick={() => demoDialogRef.current.open()}
            >
              Carregar Modo Demo
            </GlassButton>
          </div>
        </div>
      )
    }

    if (activeView === 'conflicts') {
      return (
        <ConflictsView
          conflicts={openConflicts}
          notesById={notesById}
          resolvingId={resolvingConflictId}
          onResolve={handleResolveConflict}
          onInspectNote={handleSelectNote}
        />
      )
    }

    if (activeView === 'list') {
      return (
        <div className="flex h-full min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto p-5 pt-12 2xl:pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-display text-title text-foreground">
              Índice de Notas ({filtered.nodes.length})
            </h1>
            {filters.themeFilter && (
              <button
                type="button"
                onClick={() => setThemeFilter(null)}
                className="press max-w-full truncate rounded-full border border-border bg-surface px-3 py-1 font-mono text-caption text-muted-foreground hover:text-foreground"
              >
                Tema: {filters.themeFilter} ×
              </button>
            )}
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {filtered.nodes.map((note) => (
              <button
                key={note.id}
                type="button"
                onClick={() => handleSelectNote(note.id)}
                className="press flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl border border-border bg-surface/90 p-4 text-left hover:border-border-strong"
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <StatusIndicator status={note.status} />
                  <span className="shrink-0 font-mono text-micro uppercase text-muted-foreground">
                    {note.source_type}
                  </span>
                </div>
                <span className="break-words font-medium text-body text-foreground">
                  {note.title}
                </span>
                {note.summary && (
                  <p className="line-clamp-2 break-words text-body-sm text-muted-foreground">
                    {note.summary}
                  </p>
                )}
                {note.concepts.length > 0 && (
                  <div className="mt-auto flex flex-wrap gap-1 pt-1">
                    {note.concepts.slice(0, 3).map((concept) => (
                      <ConceptChip key={concept} label={concept} />
                    ))}
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      )
    }

    return (
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center text-body-sm text-muted-foreground">
            Preparando mapa interativo…
          </div>
        }
      >
        <KnowledgeGraphCanvas
          nodes={filtered.nodes}
          edges={filtered.edges}
          conflictedNodeIds={filtered.conflictedNodeIds}
          theme={theme}
          selectedNoteId={inspectedNoteId}
          highlightedNoteIds={highlightedNoteIds}
          selectedEdge={selectedEdge}
          filters={filters}
          onSelectNote={handleSelectNote}
          onSelectEdge={setSelectedEdge}
          onConfirmEdge={handleConfirmEdge}
          onDeleteEdge={handleDeleteEdge}
          onOpenConflicts={() => {
            setSelectedEdge(null)
            setActiveView('conflicts')
          }}
          onToggleSourceType={toggleSourceType}
          onToggleConnectionType={toggleConnectionType}
          onChangeColorBy={setColorBy}
          onChangeMinConfidence={setMinConfidence}
          onChangeShowLabels={setShowLabels}
          onChangeOnlyContradictions={setOnlyContradictions}
          onClearThemeFilter={() => setThemeFilter(null)}
        />
      </Suspense>
    )
  }

  return (
    <>
      <WorkspaceShell
        activeView={activeView}
        onViewChange={(next) => {
          setActiveView(next)
          setSelectedEdge(null)
        }}
        theme={theme}
        onToggleTheme={toggleTheme}
        stats={stats}
        notes={notes}
        themes={themes}
        onSelectNote={(noteId) => {
          setActiveView('graph')
          handleSelectNote(noteId)
        }}
        onSelectTheme={(themeName) => {
          setThemeFilter(themeName)
          setActiveView('graph')
        }}
        onAskMemory={(question) => {
          setActiveView('graph')
          setPanel({ kind: 'rag', question })
        }}
        onOpenAskPanel={() => {
          setSelectedEdge(null)
          setPanel({ kind: 'rag', question: '' })
        }}
        onOpenNewNote={() => {
          setSelectedEdge(null)
          setHighlightedNoteIds(new Set())
          setPanel({ kind: 'capture' })
        }}
        onExport={handleExport}
        byokActive={byokActive}
        onOpenByokSettings={() => {
          setByokInput(getStoredByokKey() ?? '')
          byokDialogRef.current.open()
        }}
        onRequestResetDemo={() => demoDialogRef.current.open()}
        panelTitle={panelTitle}
        panelOpen={panel.kind !== 'closed'}
        onClosePanel={() => {
          setPanel({ kind: 'closed' })
          setHighlightedNoteIds(new Set())
        }}
        panelContent={renderPanelContent()}
        stageContent={renderStage()}
      />

      {/* Diálogo Apple HIG para exclusão irreversível de nota (F04) */}
      <GlassDialog alert controller={deleteConfirmRef.current.controller}>
        <GlassDialogContent>
          <GlassDialogTitle>Excluir esta nota?</GlassDialogTitle>
          <GlassDialogDescription>
            {pendingDeleteNote
              ? `“${pendingDeleteNote.title}” e todas as conexões ligadas a ela serão removidas permanentemente.`
              : 'As conexões ligadas a ela também serão removidas.'}
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>Cancelar</GlassDialogClose>
            <GlassDialogClose variant="solid" value="confirm">
              Excluir nota
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Diálogo com GlassSlideToConfirm para restaurar Modo Demo sem reset acidental (F16) */}
      <GlassDialog controller={demoDialogRef.current}>
        <GlassDialogContent>
          <GlassDialogTitle>Restaurar Modo Demo</GlassDialogTitle>
          <GlassDialogDescription>
            Substitui a base atual pelo conjunto curado de 15 notas e 2 contradições reais.
          </GlassDialogDescription>
          <div className="my-2">
            <GlassSlideToConfirm
              size="sm"
              pendingLabel="Restaurando…"
              successLabel="Restaurado"
              errorLabel="Falhou — tente deslizar novamente"
              resetAfter={1200}
              fillClassName="bg-brand text-white"
              onConfirm={handleConfirmDemoReset}
            >
              Deslize para restaurar Demo
            </GlassSlideToConfirm>
          </div>
          <GlassDialogFooter>
            <GlassDialogClose>Cancelar</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Diálogo BYOK — chave própria mantida apenas em sessionStorage (Plano 06 Seção 1) */}
      <GlassDialog controller={byokDialogRef.current}>
        <GlassDialogContent>
          <GlassDialogTitle>Chave própria do Gemini (BYOK)</GlassDialogTitle>
          <GlassDialogDescription>
            Opcional: use sua chave gratuita do Google AI Studio para testar sem o limite diário do
            demo. Ela fica apenas na aba atual (sessionStorage) e nunca é salva no banco.
          </GlassDialogDescription>
          <div className="my-2 min-w-0">
            <Field name="byok_api_key" className="flex min-w-0 w-full flex-col gap-1.5">
              <FieldLabel className="text-body-sm font-medium text-foreground">
                GEMINI_API_KEY
              </FieldLabel>
              <GlassInput
                type="password"
                size="md"
                material="tinted"
                className="!w-full max-w-full bg-muted"
                placeholder="AIza…"
                value={byokInput}
                onValueChange={setByokInput}
                clearLabel="Limpar chave"
                autoComplete="off"
              />
            </Field>
          </div>
          <GlassDialogFooter>
            <GlassDialogClose>Cancelar</GlassDialogClose>
            {byokActive && (
              <GlassDialogClose
                variant="destructive"
                onClick={() => {
                  setStoredByokKey(null)
                  setByokInput('')
                  setByokActive(false)
                  toast.info('Chave própria removida', {
                    description: 'Voltando a usar a cota de demonstração do servidor.',
                  })
                }}
              >
                Remover chave
              </GlassDialogClose>
            )}
            <GlassDialogClose
              variant="solid"
              onClick={() => {
                const cleaned = byokInput.trim()
                setStoredByokKey(cleaned || null)
                setByokActive(Boolean(cleaned))
                toast.success(
                  cleaned
                    ? 'Chave própria ativa nesta sessão'
                    : 'Usando chave de demonstração do servidor',
                )
              }}
            >
              Salvar na sessão
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </>
  )
}
