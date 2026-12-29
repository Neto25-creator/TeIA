import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Add01Icon,
  Cancel01Icon,
  Download01Icon,
  Folder01Icon,
  Key01Icon,
  MoreHorizontalIcon,
  Moon02Icon,
  NoteIcon,
  RefreshIcon,
  SparklesIcon,
  Sun03Icon,
} from '@hugeicons/core-free-icons'

import {
  GlassBadge,
  GlassButton,
  GlassCounter,
  GlassTabs,
  type GlassTabOption,
} from '@/components/liquid-glass'
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator,
  GlassDropdownMenuTrigger,
} from '@/components/liquid-glass/glass-dropdown-menu'
import {
  GlassSearch,
  type GlassSearchItem,
  type GlassSearchLayer,
} from '@/components/liquid-glass/glass-search'
import { GlassToaster } from '@/components/liquid-glass/glass-toast'
import type { AppTheme } from '@/hooks/useTheme'
import { cn } from '@/lib/utils'
import type { GraphStats, NoteRead, ThemeCluster } from '@/types/api'

export type WorkspaceView = 'graph' | 'conflicts' | 'list'

const VIEW_OPTIONS: readonly GlassTabOption<WorkspaceView>[] = [
  { value: 'graph', label: 'Grafo' },
  { value: 'conflicts', label: 'Conflitos' },
  { value: 'list', label: 'Lista' },
]

export interface WorkspaceShellProps {
  activeView: WorkspaceView
  onViewChange: (view: WorkspaceView) => void
  theme: AppTheme
  onToggleTheme: () => void
  stats: GraphStats
  notes: NoteRead[]
  themes: ThemeCluster[]
  onSelectNote: (noteId: string) => void
  onSelectTheme: (themeName: string) => void
  onAskMemory: (question: string) => void
  onOpenAskPanel?: () => void
  onOpenNewNote: () => void
  onExport: (format: 'json' | 'markdown') => void
  onOpenByokSettings?: () => void
  byokActive?: boolean
  onRequestResetDemo: () => void
  panelTitle?: string
  panelOpen: boolean
  onClosePanel: () => void
  panelContent?: ReactNode
  stageContent: ReactNode
}

/**
 * Shell principal em tela cheia (h-dvh) seguindo estritamente o Plano 05:
 * - Barra superior em linha única de 48px, sem overflow horizontal de 1024px a 2560px+
 * - Palco principal sobre --stage com textura sutil (.stage-dot-grid)
 * - Painel lateral direito retrátil em superfície plana (--surface, nunca GlassCard)
 */
export function WorkspaceShell({
  activeView,
  onViewChange,
  theme,
  onToggleTheme,
  stats,
  notes,
  themes,
  onSelectNote,
  onSelectTheme,
  onAskMemory,
  onOpenAskPanel,
  onOpenNewNote,
  onExport,
  onOpenByokSettings,
  byokActive = false,
  onRequestResetDemo,
  panelTitle,
  panelOpen,
  onClosePanel,
  panelContent,
  stageContent,
}: WorkspaceShellProps) {
  const searchContainerRef = useRef<HTMLDivElement>(null)
  const searchStateRef = useRef({ query: '', layer: null as string | null })

  // Recolhe automaticamente a barra de pesquisa (GlassSearch) ao clicar fora dela,
  // preservando a animação nativa sem editar arquivos internos de components/liquid-glass/.
  useEffect(() => {
    const collapseSearch = () => {
      const container = searchContainerRef.current
      if (!container) return
      const input = container.querySelector<HTMLInputElement>('input')
      if (!input) return

      const dispatchEscape = () => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        )
      }

      const hasQuery = searchStateRef.current.query.length > 0 || input.value.length > 0
      const hasLayer = searchStateRef.current.layer !== null

      if (hasQuery) {
        dispatchEscape()
        if (hasLayer) {
          queueMicrotask(() => {
            dispatchEscape()
            input.blur()
          })
          return
        }
      } else if (hasLayer) {
        dispatchEscape()
      }

      input.blur()
    }

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const container = searchContainerRef.current
      if (!container) return
      if (event.target instanceof Node && container.contains(event.target)) {
        return
      }
      const input = container.querySelector<HTMLInputElement>('input')
      const isExpanded =
        searchStateRef.current.query.length > 0 ||
        searchStateRef.current.layer !== null ||
        (input !== null && (input.value.length > 0 || document.activeElement === input))

      if (isExpanded) {
        collapseSearch()
      }
    }

    document.addEventListener('pointerdown', handleOutsidePointerDown, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true)
    }
  }, [])

  const searchLayers = useMemo<GlassSearchLayer[]>(() => {
    const noteItems: GlassSearchItem[] = notes.map((note) => ({
      value: note.id,
      label: note.title,
      description: note.summary || note.primary_theme || note.source_type,
      keywords: [
        note.primary_theme ?? '',
        note.summary ?? '',
        note.content.slice(0, 400),
        ...note.concepts,
      ],
    }))

    const themeItems: GlassSearchItem[] = themes.map((cluster) => ({
      value: cluster.name,
      label: cluster.name,
      description: `${cluster.count} ${cluster.count === 1 ? 'nota' : 'notas'}`,
    }))

    return [
      {
        value: 'ask',
        label: 'Perguntar',
        icon: <HugeiconsIcon icon={SparklesIcon} />,
        search: async (query: string) => {
          const clean = query.trim()
          if (clean.length < 2) return []
          return [
            {
              value: clean,
              label: `Perguntar à IA: "${clean}"`,
              description: 'Consultar sua memória e citar as notas de origem',
              keywords: [clean],
            },
          ]
        },
      },
      {
        value: 'notes',
        label: 'Notas',
        icon: <HugeiconsIcon icon={NoteIcon} />,
        items: noteItems,
      },
      {
        value: 'themes',
        label: 'Temas',
        icon: <HugeiconsIcon icon={Folder01Icon} />,
        items: themeItems,
      },
    ]
  }, [notes, themes])

  const handleSearchAction = (item: GlassSearchItem, layer: GlassSearchLayer) => {
    if (layer.value === 'notes') {
      onSelectNote(item.value)
    } else if (layer.value === 'themes') {
      onSelectTheme(item.value)
    } else if (layer.value === 'ask') {
      onAskMemory(item.value)
    }
  }

  return (
    <div className="grid h-dvh w-full max-w-full grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-background text-foreground">
      {/* BARRA SUPERIOR — altura única de 48px, projetada para caber com folga de 1024px até 2560px */}
      <header className="relative z-40 flex min-w-0 items-center justify-between gap-2.5 overflow-visible border-b border-border bg-background/95 px-3 py-2.5 xl:gap-3 xl:px-4">
        {/* Esquerda: Marca + Badge Demo + Métricas (no header em >= 1536px; no palco abaixo disso) */}
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="font-display text-base tracking-tight whitespace-nowrap text-foreground xl:text-lg">
              Mapa Mental Vivo
            </span>
            {stats.is_demo_active && <GlassBadge>Demo</GlassBadge>}
          </div>

          <div
            aria-label="Métricas da base"
            className="hidden items-center gap-3 border-l border-border pl-3 font-mono text-caption whitespace-nowrap text-muted-foreground 2xl:flex"
          >
            <span className="inline-flex items-center gap-1">
              <GlassCounter value={stats.total_notes} className="text-foreground" />
              <span>notas</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <GlassCounter value={stats.total_connections} className="text-foreground" />
              <span>conexões</span>
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1',
                stats.open_conflicts > 0 && 'text-kind-removed',
              )}
            >
              <GlassCounter value={stats.open_conflicts} />
              <span>conflitos</span>
            </span>
          </div>
        </div>

        {/* Centro: GlassSearch fluido (cresce/encolhe entre os lados sem empurrar botões) */}
        <div className="relative z-50 flex min-w-0 flex-1 justify-center px-1">
          <div ref={searchContainerRef} className="w-full max-w-[440px] min-w-[160px]">
            <GlassSearch
              label="Buscar notas, temas ou perguntar à memória"
              placeholder="Buscar notas ou perguntar…"
              layers={searchLayers}
              layersAfter={1200}
              onAction={handleSearchAction}
              onQueryChange={(next) => {
                searchStateRef.current.query = next
              }}
              onLayerChange={(next) => {
                searchStateRef.current.layer = next
              }}
              empty="Nenhum registro encontrado na memória."
              className="!w-full max-w-full"
            />
          </div>
        </div>

        {/* Direita: Controles alinhados em 48px (size="lg") com gap-2 mínimo anti-fusão */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden lg:block">
            <GlassTabs<WorkspaceView>
              aria-label="Visões da rede de conhecimento"
              size="lg"
              value={activeView}
              onValueChange={onViewChange}
              options={VIEW_OPTIONS}
            />
          </div>

          {onOpenAskPanel && (
            <>
              {/* Em telas 1024–1279px: ícone compacto 48x48 (wrapper evita conflito hidden vs inline-flex do GlassButton) */}
              <div className="xl:hidden">
                <GlassButton
                  size="lg"
                  material="tinted"
                  className="w-12 !px-0 bg-muted text-foreground"
                  aria-label="Perguntar à memória"
                  title="Perguntar à memória"
                  icon={<HugeiconsIcon icon={SparklesIcon} />}
                  onClick={onOpenAskPanel}
                />
              </div>
              {/* Em telas >= 1280px: ícone + rótulo */}
              <div className="hidden xl:block">
                <GlassButton
                  size="lg"
                  material="tinted"
                  className="bg-muted !px-4 text-foreground"
                  icon={<HugeiconsIcon icon={SparklesIcon} />}
                  onClick={onOpenAskPanel}
                >
                  Perguntar
                </GlassButton>
              </div>
            </>
          )}

          <GlassButton
            size="lg"
            material="tinted"
            className="bg-brand !px-4 text-white xl:!px-5"
            icon={<HugeiconsIcon icon={Add01Icon} />}
            onClick={onOpenNewNote}
          >
            Nova nota
          </GlassButton>

          <GlassDropdownMenu>
            <GlassDropdownMenuTrigger asChild>
              <GlassButton
                size="lg"
                material="tinted"
                className="w-12 !px-0 bg-muted text-foreground"
                aria-label="Opções da base"
                icon={<HugeiconsIcon icon={MoreHorizontalIcon} />}
              />
            </GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent align="end">
              <GlassDropdownMenuItem onSelect={onToggleTheme}>
                <HugeiconsIcon icon={theme === 'dark' ? Sun03Icon : Moon02Icon} />
                <span>{theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => onExport('json')}>
                <HugeiconsIcon icon={Download01Icon} />
                <span>Exportar JSON</span>
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => onExport('markdown')}>
                <HugeiconsIcon icon={Download01Icon} />
                <span>Exportar Markdown</span>
              </GlassDropdownMenuItem>
              {onOpenByokSettings && (
                <GlassDropdownMenuItem onSelect={onOpenByokSettings}>
                  <HugeiconsIcon icon={Key01Icon} />
                  <span>{byokActive ? 'Chave Gemini (ativa)' : 'Usar chave própria (BYOK)'}</span>
                </GlassDropdownMenuItem>
              )}
              <GlassDropdownMenuSeparator />
              <GlassDropdownMenuItem onSelect={onRequestResetDemo}>
                <HugeiconsIcon icon={RefreshIcon} />
                <span>Restaurar Modo Demo</span>
              </GlassDropdownMenuItem>
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </div>
      </header>

      {/* ÁREA PRINCIPAL — Palco + Painel Direito retrátil */}
      <div className="relative flex min-h-0 min-w-0 gap-3 overflow-hidden p-3">
        <main className="stage-dot-grid relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl border border-border">
          {/* Abas compactas apenas abaixo de lg (1024px) */}
          <div className="flex justify-center p-3 lg:hidden">
            <GlassTabs<WorkspaceView>
              aria-label="Visões da rede de conhecimento"
              size="md"
              value={activeView}
              onValueChange={onViewChange}
              options={VIEW_OPTIONS}
            />
          </div>

          {/* Métricas discretas no palco quando a tela é < 1536px (evita lotar a barra superior) */}
          <div
            aria-label="Resumo da base"
            className="pointer-events-none absolute top-3 right-3 z-10 hidden items-center gap-3 rounded-full border border-border bg-surface/85 px-3 py-1 font-mono text-micro text-muted-foreground backdrop-blur-sm lg:flex 2xl:hidden"
          >
            <span className="inline-flex items-center gap-1">
              <GlassCounter value={stats.total_notes} className="text-foreground" />
              <span>notas</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <GlassCounter value={stats.total_connections} className="text-foreground" />
              <span>conexões</span>
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1',
                stats.open_conflicts > 0 && 'text-kind-removed',
              )}
            >
              <GlassCounter value={stats.open_conflicts} />
              <span>conflitos</span>
            </span>
          </div>

          {stageContent}
        </main>

        {/* Painel Lateral Direito — superfície plana (--surface), largura adaptada por tela */}
        {panelOpen && (
          <aside
            aria-label={panelTitle || 'Painel contextual'}
            className={cn(
              'fixed inset-y-3 right-3 z-40 flex w-[min(380px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-xl transition-transform duration-200 ease-[var(--ease-drawer)]',
              'lg:static lg:z-auto lg:w-[340px] lg:shrink-0 lg:shadow-none xl:w-[380px] 2xl:w-[400px]',
            )}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 className="min-w-0 truncate font-display text-base text-foreground">
                {panelTitle || 'Detalhes'}
              </h2>
              <button
                type="button"
                onClick={onClosePanel}
                aria-label="Fechar painel"
                className="press inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
              </button>
            </div>
            <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto p-4">
              {panelContent}
            </div>
          </aside>
        )}
      </div>

      {/* Toast global montado uma única vez na raiz */}
      <GlassToaster
        side="bottom"
        align="end"
        labels={{ less: 'Recolher', clear: 'Limpar' }}
      />
    </div>
  )
}
