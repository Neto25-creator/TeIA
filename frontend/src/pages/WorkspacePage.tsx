import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  apiClient,
  getStoredByokConfig,
  setStoredByokConfig,
  type ByokConfig,
} from '@/api/client'
import { NoteCapturePanel } from '@/components/capture/NoteCapturePanel'
import { ConflictsView } from '@/components/conflicts/ConflictsView'
import { WorkspaceShell, type WorkspaceView } from '@/components/layout/WorkspaceShell'
import { NotesListView } from '@/components/list/NotesListView'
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
import { toast } from '@/components/liquid-glass/glass-toast'
import { AiProviderDialog, getAiProviderLabel } from '@/components/settings/AiProviderDialog'
import { GoogleAuthDialog } from '@/components/settings/GoogleAuthDialog'
import { EmptyWorkspaceChoice } from '@/components/workspace/EmptyWorkspaceChoice'

const KnowledgeGraphCanvas = lazy(() =>
  import('@/components/graph/KnowledgeGraphCanvas').then((m) => ({
    default: m.KnowledgeGraphCanvas,
  })),
)
import { NoteInspectorPanel } from '@/components/panels/NoteInspectorPanel'
import { RagAnswerView } from '@/components/panels/RagAnswerView'
import {
  useAccountAiSettingsQuery,
  useClearWorkspaceMutation,
  useDeleteAccountAiSettingsMutation,
  useDeleteConnectionMutation,
  useDeleteNoteMutation,
  useGraphQuery,
  useHealthQuery,
  useResetDemoMutation,
  useSaveAccountAiSettingsMutation,
  useUpdateConnectionMutation,
} from '@/hooks/useGraphData'
import { useGoogleAuth } from '@/hooks/useGoogleAuth'
import { useGraphEvents } from '@/hooks/useGraphEvents'
import { useGraphFilters } from '@/hooks/useGraphFilters'
import { useTheme } from '@/hooks/useTheme'
import type {
  ConflictResolution,
  ConnectionRead,
  NoteRead,
  SSEEventPayload,
} from '@/types/api'

type PanelMode =
  | { kind: 'closed' }
  | { kind: 'inspector'; noteId: string; edit?: boolean }
  | { kind: 'capture' }
  | { kind: 'rag'; question: string }

export function WorkspacePage() {
  const queryClient = useQueryClient()
  const { theme, toggleTheme } = useTheme()
  const {
    googleUser,
    isFirebaseConfigured,
    authLoading,
    isSigningIn,
    authError,
    clearAuthError,
    signInWithGoogle,
    signOutGoogle,
  } = useGoogleAuth({
    onAuthChange: () => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['health'] })
      void queryClient.invalidateQueries({ queryKey: ['note'] })
      void queryClient.invalidateQueries({ queryKey: ['ai-settings'] })
    },
  })
  const [activeView, setActiveView] = useState<WorkspaceView>('graph')
  const [panel, setPanel] = useState<PanelMode>({ kind: 'closed' })
  const [selectedEdge, setSelectedEdge] = useState<ConnectionRead | null>(null)
  const [highlightedNoteIds, setHighlightedNoteIds] = useState<Set<string>>(() => new Set())
  const [pendingDeleteNote, setPendingDeleteNote] = useState<Pick<NoteRead, 'id' | 'title'> | null>(
    null,
  )
  const [resolvingConflictId, setResolvingConflictId] = useState<string | null>(null)
  const [slowWakeup, setSlowWakeup] = useState(false)
  const [byokConfig, setByokConfig] = useState<ByokConfig | null>(() => getStoredByokConfig())
  const [authDialogReason, setAuthDialogReason] = useState<string | null>(null)
  const pendingAfterAuthRef = useRef<'open-capture' | 'open-byok-then-capture' | null>(null)

  // Controllers de diálogo (Apple HIG exclusão + Demo + Limpar grafo + Multi-IA + Google + Atalhos)
  const deleteConfirmRef = useRef(createConfirm())
  const demoDialogRef = useRef(createDialogController())
  const clearDialogRef = useRef(createDialogController())
  const byokDialogRef = useRef(createDialogController())
  const googleAuthDialogRef = useRef(createDialogController())
  const shortcutsDialogRef = useRef(createDialogController())

  const ownerUid = googleUser?.uid ?? null
  const healthQuery = useHealthQuery({ enabled: !authLoading, ownerUid })
  const graphQuery = useGraphQuery(false, { enabled: !authLoading, ownerUid })
  const accountAiSettingsQuery = useAccountAiSettingsQuery({
    enabled: !authLoading && Boolean(googleUser),
    ownerUid,
  })
  const saveAccountAiMutation = useSaveAccountAiSettingsMutation()
  const deleteAccountAiMutation = useDeleteAccountAiSettingsMutation()
  const deleteNoteMutation = useDeleteNoteMutation()
  const updateConnMutation = useUpdateConnectionMutation()
  const deleteConnMutation = useDeleteConnectionMutation()
  const resetDemoMutation = useResetDemoMutation()
  const clearWorkspaceMutation = useClearWorkspaceMutation()

  const accountAiSettings = googleUser ? (accountAiSettingsQuery.data ?? null) : null
  const activeAiProvider =
    (accountAiSettings?.configured ? accountAiSettings.provider : null) ??
    byokConfig?.provider ??
    null
  const hasAnyAiKeyConfigured = Boolean(activeAiProvider)

  // Quando a conta já possui chave criptografada no backend, limpa eventual chave temporária de sessionStorage
  useEffect(() => {
    if (googleUser && accountAiSettings?.configured && byokConfig) {
      setStoredByokConfig(null)
      setByokConfig(null)
    }
  }, [googleUser, accountAiSettings?.configured, byokConfig])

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
    resetFilters,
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
    setPanel({ kind: 'inspector', noteId, edit: false })
  }, [])

  const handleEditNote = useCallback((noteId: string) => {
    setSelectedEdge(null)
    setActiveView('graph')
    setPanel({ kind: 'inspector', noteId, edit: true })
  }, [])

  const handleRequestDeleteNote = useCallback(
    async (note: Pick<NoteRead, 'id' | 'title'>) => {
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
    (connectionId: string, resolution: ConflictResolution, chosenNoteId?: string) => {
      setResolvingConflictId(connectionId)
      updateConnMutation.mutate(
        {
          connectionId,
          payload: chosenNoteId
            ? { resolution, chosen_note_id: chosenNoteId }
            : { resolution },
        },
        {
          onSuccess: () => {
            const labels: Record<ConflictResolution, string> = {
              resolved_evolution: chosenNoteId
                ? 'Caminho escolhido mantido no grafo; a outra opção foi arquivada no histórico.'
                : 'Convertida em relação de Evolução.',
              resolved_context: 'Marcada como válida em contextos diferentes.',
              dismissed: 'Falso alerta descartado e bloqueado contra recorrência.',
            }
            if (chosenNoteId) {
              setSelectedEdge(null)
              setPanel((prev) =>
                prev.kind === 'inspector' && prev.noteId !== chosenNoteId
                  ? { kind: 'inspector', noteId: chosenNoteId, edit: false }
                  : prev,
              )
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
    toast.success('Modo Demo carregado', {
      description: `${res.notes_created} notas e ${res.contradictions_count} contradições prontas.`,
    })
    window.setTimeout(() => demoDialogRef.current.close(), 600)
  }, [resetDemoMutation, setThemeFilter])

  const handleStartDemoFromEmpty = useCallback(async () => {
    try {
      const res = await resetDemoMutation.mutateAsync()
      setSelectedEdge(null)
      setPanel({ kind: 'closed' })
      setHighlightedNoteIds(new Set())
      setThemeFilter(null)
      toast.success('Modo Demo gratuito iniciado', {
        description: `${res.notes_created} notas carregadas (limite gratuito diário ativo).`,
      })
    } catch (err) {
      toast.error('Não foi possível carregar o Modo Demo', {
        description: err instanceof Error ? err.message : 'Tente novamente.',
      })
    }
  }, [resetDemoMutation, setThemeFilter])

  const handleConfirmClearWorkspace = useCallback(async () => {
    await clearWorkspaceMutation.mutateAsync()
    setSelectedEdge(null)
    setPanel({ kind: 'closed' })
    setHighlightedNoteIds(new Set())
    setThemeFilter(null)
    setActiveView('graph')
    toast.success('Grafo limpo', {
      description: 'Comece do zero com sua própria API key ou carregue o Demo quando quiser.',
    })
    window.setTimeout(() => clearDialogRef.current.close(), 600)
  }, [clearWorkspaceMutation, setThemeFilter])

  const requiresGoogleForWrite = !stats.is_demo_active && !googleUser

  const promptGoogleAuth = useCallback(
    (reason: string, afterAuth: 'open-capture' | 'open-byok-then-capture' | null = null) => {
      clearAuthError()
      setAuthDialogReason(reason)
      pendingAfterAuthRef.current = afterAuth
      googleAuthDialogRef.current.open()
    },
    [clearAuthError],
  )

  const handleOpenNewNote = useCallback(() => {
    if (requiresGoogleForWrite) {
      promptGoogleAuth(
        'Faça login com sua conta Google para criar e salvar ideias no seu grafo.',
        'open-capture',
      )
      return
    }
    setSelectedEdge(null)
    setHighlightedNoteIds(new Set())
    setPanel({ kind: 'capture' })
  }, [requiresGoogleForWrite, promptGoogleAuth])

  const handleStartOwnGraphFromEmpty = useCallback(() => {
    if (!googleUser) {
      promptGoogleAuth(
        'Entre com sua conta Google para criar e salvar seu grafo próprio.',
        hasAnyAiKeyConfigured ? 'open-capture' : 'open-byok-then-capture',
      )
      return
    }
    if (!hasAnyAiKeyConfigured) {
      byokDialogRef.current.open()
      return
    }
    setSelectedEdge(null)
    setHighlightedNoteIds(new Set())
    setPanel({ kind: 'capture' })
  }, [googleUser, hasAnyAiKeyConfigured, promptGoogleAuth])

  const handleDeleteNoteFromCanvas = useCallback(
    (note: NoteRead) => {
      void handleRequestDeleteNote(note)
    },
    [handleRequestDeleteNote],
  )

  const handleOpenConflictsFromCanvas = useCallback(() => {
    setSelectedEdge(null)
    setActiveView('conflicts')
  }, [])

  const handleClearThemeFilter = useCallback(() => {
    setThemeFilter(null)
  }, [setThemeFilter])

  const handleExport = (format: 'json' | 'markdown') => {
    void apiClient.downloadExport(format).catch((err) => {
      toast.error('Erro ao exportar base', {
        description: err instanceof Error ? err.message : 'Tente novamente.',
      })
    })
  }

  const panelTitle =
    panel.kind === 'capture'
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
          startInEditMode={Boolean(panel.edit)}
          onNavigateToNote={handleSelectNote}
          onSelectTheme={(themeName) => {
            setThemeFilter(themeName)
            setActiveView('graph')
          }}
          onRequestDeleteNote={(note) => void handleRequestDeleteNote(note)}
          onOpenConflicts={() => setActiveView('conflicts')}
          onClose={() => {
            setPanel({ kind: 'closed' })
            setHighlightedNoteIds(new Set())
          }}
          showViewInGraph={activeView === 'list'}
          onViewInGraph={() => setActiveView('graph')}
        />
      )
    }

    if (panel.kind === 'capture') {
      return (
        <NoteCapturePanel
          requiresAuth={requiresGoogleForWrite}
          onRequireAuth={() =>
            promptGoogleAuth(
              'Faça login com sua conta Google para salvar ideias no seu grafo.',
              'open-capture',
            )
          }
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

    if (authLoading || graphQuery.isPending) {
      return null
    }

    // Estado vazio da base: escolha limpa entre grafo próprio (BYOK + Google) ou Modo Demo gratuito
    if (notes.length === 0) {
      return (
        <EmptyWorkspaceChoice
          googleUser={googleUser}
          byokConfig={byokConfig}
          freeNotesLimit={healthQuery.data?.free_notes_limit ?? 5}
          freeNotesRemaining={healthQuery.data?.free_notes_remaining ?? 5}
          freeQueriesLimit={healthQuery.data?.free_queries_limit ?? 10}
          loadingDemo={resetDemoMutation.isPending}
          onStartOwnGraph={handleStartOwnGraphFromEmpty}
          onStartDemo={() => void handleStartDemoFromEmpty()}
        />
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
        <NotesListView
          notes={filtered.nodes}
          edges={filtered.edges}
          conflictedNodeIds={filtered.conflictedNodeIds}
          theme={theme}
          selectedNoteId={inspectedNoteId}
          activeThemeFilter={filters.themeFilter}
          onClearThemeFilter={handleClearThemeFilter}
          onSelectNote={handleSelectNote}
        />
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
          onEditNote={handleEditNote}
          onDeleteNote={handleDeleteNoteFromCanvas}
          onSelectEdge={setSelectedEdge}
          onConfirmEdge={handleConfirmEdge}
          onDeleteEdge={handleDeleteEdge}
          onOpenConflicts={handleOpenConflictsFromCanvas}
          onToggleSourceType={toggleSourceType}
          onToggleConnectionType={toggleConnectionType}
          onChangeColorBy={setColorBy}
          onChangeMinConfidence={setMinConfidence}
          onChangeShowLabels={setShowLabels}
          onChangeOnlyContradictions={setOnlyContradictions}
          onClearThemeFilter={handleClearThemeFilter}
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
        activeTheme={filters.themeFilter}
        onClearTheme={() => {
          setThemeFilter(null)
          setSelectedEdge(null)
        }}
        onAskMemory={(question) => {
          setActiveView('graph')
          setPanel({ kind: 'rag', question })
        }}
        onOpenNewNote={handleOpenNewNote}
        onOpenConflicts={() => {
          setSelectedEdge(null)
          setActiveView('conflicts')
        }}
        onResetFilters={() => {
          resetFilters()
          toast.info('Filtros do mapa restaurados')
        }}
        onOpenShortcuts={() => shortcutsDialogRef.current.open()}
        onExport={handleExport}
        activeByokProvider={activeAiProvider}
        onOpenByokSettings={() => byokDialogRef.current.open()}
        googleUser={googleUser}
        onOpenGoogleAuth={() => {
          setAuthDialogReason(null)
          pendingAfterAuthRef.current = null
          googleAuthDialogRef.current.open()
        }}
        onRequestResetDemo={() => {
          if (notes.length === 0) {
            void handleStartDemoFromEmpty()
          } else {
            demoDialogRef.current.open()
          }
        }}
        onRequestClearWorkspace={() => clearDialogRef.current.open()}
        freeNotesLimit={healthQuery.data?.free_notes_limit ?? 5}
        freeNotesRemaining={healthQuery.data?.free_notes_remaining ?? 5}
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

      {/* Diálogo com GlassSlideToConfirm para carregar exemplo (Demo) sem sobrescrever por acidente */}
      <GlassDialog controller={demoDialogRef.current}>
        <GlassDialogContent>
          <GlassDialogTitle>Carregar exemplo (Modo Demo)</GlassDialogTitle>
          <GlassDialogDescription>
            Substitui a base atual pelo conjunto de exemplo com 15 notas e 2 contradições reais
            (limite gratuito de inclusões).
          </GlassDialogDescription>
          <div className="my-2">
            <GlassSlideToConfirm
              size="sm"
              pendingLabel="Carregando…"
              successLabel="Carregado"
              errorLabel="Falhou — tente deslizar novamente"
              resetAfter={1200}
              fillClassName="bg-brand text-white"
              onConfirm={handleConfirmDemoReset}
            >
              Deslize para carregar Demo
            </GlassSlideToConfirm>
          </div>
          <GlassDialogFooter>
            <GlassDialogClose>Cancelar</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Diálogo com GlassSlideToConfirm para limpar completamente o grafo e começar do zero */}
      <GlassDialog controller={clearDialogRef.current}>
        <GlassDialogContent>
          <GlassDialogTitle>Limpar grafo e começar do zero</GlassDialogTitle>
          <GlassDialogDescription>
            Remove todas as notas e conexões atuais para iniciar um grafo em branco.
          </GlassDialogDescription>
          <div className="my-2">
            <GlassSlideToConfirm
              size="sm"
              pendingLabel="Limpando…"
              successLabel="Grafo limpo"
              errorLabel="Falhou — tente deslizar novamente"
              resetAfter={1200}
              fillClassName="bg-red-600 text-white"
              onConfirm={handleConfirmClearWorkspace}
            >
              Deslize para limpar o grafo
            </GlassSlideToConfirm>
          </div>
          <GlassDialogFooter>
            <GlassDialogClose>Cancelar</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      {/* Diálogo de login com conta Google (Firebase Auth) */}
      <GoogleAuthDialog
        controller={googleAuthDialogRef.current}
        user={googleUser}
        reason={authDialogReason}
        isConfigured={isFirebaseConfigured}
        isSigningIn={isSigningIn}
        authError={authError}
        onSignIn={async () => {
          const signedIn = await signInWithGoogle()
          if (!signedIn) return
          googleAuthDialogRef.current.close()
          toast.success('Conta Google conectada', {
            description: 'Suas ideias e seu grafo agora ficam salvos na sua conta.',
          })
          const next = pendingAfterAuthRef.current
          pendingAfterAuthRef.current = null
          setAuthDialogReason(null)
          if (next === 'open-byok-then-capture') {
            try {
              const saved = await apiClient.getAiSettings()
              if (saved.configured) {
                setSelectedEdge(null)
                setHighlightedNoteIds(new Set())
                setPanel({ kind: 'capture' })
                return
              }
            } catch {
              // Se não conseguir verificar agora, abre o diálogo BYOK normalmente
            }
            window.setTimeout(() => byokDialogRef.current.open(), 180)
          } else if (next === 'open-capture') {
            setSelectedEdge(null)
            setHighlightedNoteIds(new Set())
            setPanel({ kind: 'capture' })
          }
        }}
        onSignOut={async () => {
          await signOutGoogle()
          setStoredByokConfig(null)
          setByokConfig(null)
          setSelectedEdge(null)
          setPanel({ kind: 'closed' })
          setHighlightedNoteIds(new Set())
          toast.info('Você saiu da conta Google', {
            description: 'Faça login novamente quando quiser salvar alterações no seu grafo.',
          })
        }}
      />

      {/* Diálogo estilizado Multi-IA (Gemini, ChatGPT, Claude, DeepSeek) — salvo na conta Google com criptografia */}
      <AiProviderDialog
        controller={byokDialogRef.current}
        activeConfig={byokConfig}
        savedAccountSettings={accountAiSettings}
        isSignedIn={Boolean(googleUser)}
        isSaving={saveAccountAiMutation.isPending || deleteAccountAiMutation.isPending}
        onSave={async (nextConfig) => {
          if (googleUser) {
            const saved = await saveAccountAiMutation.mutateAsync({
              provider: nextConfig.provider,
              api_key: nextConfig.apiKey,
            })
            setStoredByokConfig(null)
            setByokConfig(null)
            toast.success(`${getAiProviderLabel(saved.provider ?? nextConfig.provider)} salvo na sua conta`, {
              description: 'Sua chave ficou guardada com criptografia e será usada automaticamente.',
            })
          } else {
            setStoredByokConfig(nextConfig)
            setByokConfig(nextConfig)
            toast.success(`${getAiProviderLabel(nextConfig.provider)} conectado nesta sessão`, {
              description: 'Entre com Google se quiser manter sua chave salva na conta.',
            })
          }
          if (notes.length === 0 && googleUser) {
            setSelectedEdge(null)
            setHighlightedNoteIds(new Set())
            setPanel({ kind: 'capture' })
          }
        }}
        onDisconnect={async () => {
          if (googleUser && accountAiSettings?.configured) {
            await deleteAccountAiMutation.mutateAsync()
          }
          setStoredByokConfig(null)
          setByokConfig(null)
          toast.info('Provedor desconectado', {
            description: googleUser
              ? 'A chave foi removida da sua conta.'
              : 'Voltando a usar a cota de demonstração do servidor.',
          })
        }}
      />

      {/* Diálogo rápido de atalhos e gestos do Trama */}
      <GlassDialog controller={shortcutsDialogRef.current}>
        <GlassDialogContent>
          <GlassDialogTitle>Atalhos e gestos</GlassDialogTitle>
          <GlassDialogDescription>
            Comandos rápidos para navegar, organizar e consultar sua memória.
          </GlassDialogDescription>
          <div className="my-2 flex flex-col gap-2 text-body-sm">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 px-3 py-2">
              <span className="text-foreground">Buscar ou perguntar à memória</span>
              <kbd className="rounded-md border border-border-strong bg-surface px-2 py-0.5 font-mono text-caption text-muted-foreground">
                Ctrl / ⌘ K
              </kbd>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 px-3 py-2">
              <span className="text-foreground">Fechar painel ou menu aberto</span>
              <kbd className="rounded-md border border-border-strong bg-surface px-2 py-0.5 font-mono text-caption text-muted-foreground">
                Esc
              </kbd>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 px-3 py-2">
              <span className="text-foreground">Mover ilha inteira</span>
              <span className="font-mono text-caption text-muted-foreground">Arrastar ilha</span>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 px-3 py-2">
              <span className="text-foreground">Reorganizar card na ilha</span>
              <span className="font-mono text-caption text-muted-foreground">Arrastar card</span>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 px-3 py-2">
              <span className="text-foreground">Zoom semântico (detalhes)</span>
              <span className="font-mono text-caption text-muted-foreground">Scroll / + −</span>
            </div>
          </div>
          <GlassDialogFooter>
            <GlassDialogClose variant="solid">Entendi</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </>
  )
}
