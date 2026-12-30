import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Add01Icon,
  Alert02Icon,
  ArrowRight02Icon,
  Cancel01Icon,
  CommandIcon,
  Delete02Icon,
  Download01Icon,
  FilterIcon,
  Folder01Icon,
  Key01Icon,
  MoreHorizontalIcon,
  Moon02Icon,
  NoteIcon,
  RefreshIcon,
  Sun03Icon,
} from '@hugeicons/core-free-icons'

import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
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
import { useDesktopControlSize } from '@/hooks/useDesktopControlSize'
import type { AiProviderId } from '@/api/client'
import { getAiProviderLabel } from '@/components/settings/AiProviderDialog'
import { GoogleBrandIcon } from '@/components/settings/GoogleAuthDialog'
import type { GoogleUserPreview } from '@/hooks/useGoogleAuth'
import type { AppTheme } from '@/hooks/useTheme'
import type { GraphStats, NoteRead, ThemeCluster } from '@/types/api'

export type WorkspaceView = 'graph' | 'conflicts' | 'list'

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
  activeTheme?: string | null
  onClearTheme?: () => void
  onAskMemory: (question: string) => void
  onOpenNewNote: () => void
  onOpenConflicts?: () => void
  onResetFilters?: () => void
  onOpenShortcuts?: () => void
  onExport: (format: 'json' | 'markdown') => void
  onOpenByokSettings?: () => void
  activeByokProvider?: AiProviderId | null
  googleUser?: GoogleUserPreview | null
  onOpenGoogleAuth?: () => void
  onRequestResetDemo: () => void
  onRequestClearWorkspace?: () => void
  freeNotesLimit?: number
  freeNotesRemaining?: number
  panelTitle?: string
  panelOpen: boolean
  onClosePanel: () => void
  panelContent?: ReactNode
  stageContent: ReactNode
}

/**
 * Shell em tela cheia (100% full-bleed sem moldura):
 * - Palco do grafo ocupa toda a viewport de ponta a ponta
 * - Controles superiores flutuam em cápsulas Liquid Glass (Spotlight ⌘K + Grafo/Lista + + Nota + ⋯)
 * - Métricas discretas ficam no canto inferior direito fora do fluxo principal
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
  activeTheme = null,
  onClearTheme,
  onAskMemory,
  onOpenNewNote,
  onOpenConflicts,
  onResetFilters,
  onOpenShortcuts,
  onExport,
  onOpenByokSettings,
  activeByokProvider = null,
  googleUser = null,
  onOpenGoogleAuth,
  onRequestResetDemo,
  onRequestClearWorkspace,
  freeNotesLimit = 5,
  freeNotesRemaining = 5,
  panelTitle,
  panelOpen,
  onClosePanel,
  panelContent,
  stageContent,
}: WorkspaceShellProps) {
  const { controlSize } = useDesktopControlSize()
  const searchContainerRef = useRef<HTMLDivElement>(null)
  const searchStateRef = useRef({ query: '', layer: null as string | null })

  // Atalho ⌘K / Ctrl+K foca a barra central unificada (Spotlight)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        const input = searchContainerRef.current?.querySelector<HTMLInputElement>('input')
        input?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Recolhe automaticamente a barra Spotlight ao clicar fora dela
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

  const viewOptions = useMemo<readonly GlassTabOption<WorkspaceView>[]>(() => {
    const base: GlassTabOption<WorkspaceView>[] = [
      { value: 'graph', label: 'Grafo' },
      { value: 'list', label: 'Lista' },
    ]
    if (stats.open_conflicts > 0 || activeView === 'conflicts') {
      base.push({
        value: 'conflicts',
        'aria-label': `Conflitos (${stats.open_conflicts})`,
        label: (
          <span className="inline-flex items-center gap-1.5">
            {stats.open_conflicts > 0 && (
              <span
                aria-hidden
                className="size-1.5 rounded-full bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.75)] dark:bg-amber-400"
              />
            )}
            <span>Conflitos</span>
          </span>
        ),
      })
    }
    return base
  }, [stats.open_conflicts, activeView])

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
        icon: <HugeiconsIcon icon={ArrowRight02Icon} />,
        search: async (query: string) => {
          const clean = query.trim()
          if (clean.length < 2) return []
          return [
            {
              value: clean,
              label: `Consultar memória: "${clean}"`,
              description: 'Sintetizar resposta citando apenas suas notas',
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
    <div className="relative h-dvh w-screen overflow-hidden bg-background text-foreground">
      {/* PALCO EM 100% TELA CHEIA (sem moldura, sem caixa) */}
      <main className="stage-dot-grid relative h-full w-full overflow-hidden">{stageContent}</main>

      {/* ILHAS FLUTUANTES SUPERIORES — grid 1fr/auto/1fr mantém a pesquisa no centro exato da tela */}
      <header className="pointer-events-none absolute inset-x-4 top-3.5 z-40 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        {/* Esquerda limpa: apenas assinatura discreta */}
        <div className="pointer-events-auto flex shrink-0 items-center justify-self-start">
          <span className="font-display text-[17px] tracking-tight whitespace-nowrap text-foreground/90 select-none 2xl:text-[19px]">
            Trama
          </span>
        </div>

        {/* Centro exato da tela: Spotlight unificado (busca + consulta à memória, ⌘K) */}
        <div
          ref={searchContainerRef}
          className="group/spotlight pointer-events-auto relative z-50 w-[min(410px,36vw)] justify-self-center 2xl:w-[460px]"
        >
          <GlassSearch
            label="Buscar notas, temas ou perguntar à memória"
            placeholder={activeTheme ? 'Buscar…' : 'Buscar ou perguntar…   ⌘K'}
            layers={searchLayers}
            layersAfter={0}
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
          {activeTheme && onClearTheme && (
            <div className="pointer-events-none absolute inset-y-0 right-2.5 top-0 z-10 flex h-12 max-w-[62%] items-center transition-opacity duration-150 group-focus-within/spotlight:opacity-0">
              <button
                type="button"
                data-glass-skip=""
                aria-label={`Remover filtro do tema ${activeTheme} e voltar ao grafo completo`}
                title="Voltar ao grafo completo"
                onPointerDown={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                }}
                onClick={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  onClearTheme()
                }}
                className="press pointer-events-auto inline-flex h-8 min-w-0 items-center gap-1.5 rounded-full border border-border-strong bg-surface/85 pr-1.5 pl-3 text-[12.5px] text-foreground/85 backdrop-blur-md hover:text-foreground group-focus-within/spotlight:pointer-events-none"
              >
                <span className="shrink-0 text-muted-foreground">Tema:</span>
                <span className="min-w-0 truncate font-medium">{activeTheme}</span>
                <span
                  aria-hidden
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[13px] leading-none"
                >
                  ×
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Direita: Ilha de navegação (Grafo | Lista) + Cápsula luminosa (+ Nota) + Menu (⋯) */}
        <div className="pointer-events-auto flex shrink-0 items-center gap-2 justify-self-end">
          <GlassTabs<WorkspaceView>
            aria-label="Visões da rede de conhecimento"
            size={controlSize}
            value={activeView}
            onValueChange={onViewChange}
            options={viewOptions}
          />

          <GlassButton
            size={controlSize}
            material="tinted"
            iconPosition="start"
            className="bg-neutral-900 !px-3.5 text-white dark:bg-white/92 dark:text-neutral-950 2xl:!px-4"
            icon={<HugeiconsIcon icon={Add01Icon} />}
            onClick={onOpenNewNote}
          >
            Nota
          </GlassButton>

          <GlassDropdownMenu>
            <GlassButtonGroup size={controlSize} material="clear" aria-label="Opções da base">
              <GlassDropdownMenuTrigger asChild>
                <GlassButtonGroupItem aria-label="Opções da base">
                  <HugeiconsIcon icon={MoreHorizontalIcon} />
                </GlassButtonGroupItem>
              </GlassDropdownMenuTrigger>
            </GlassButtonGroup>
            <GlassDropdownMenuContent align="end">
              {onOpenGoogleAuth && (
                <>
                  <GlassDropdownMenuItem onSelect={onOpenGoogleAuth}>
                    <GoogleBrandIcon className="size-4 shrink-0" />
                    <span>
                      {googleUser ? 'Conta Google (conectada)' : 'Entrar com Google'}
                    </span>
                  </GlassDropdownMenuItem>
                  <GlassDropdownMenuSeparator />
                </>
              )}
              <GlassDropdownMenuItem onSelect={onToggleTheme}>
                <HugeiconsIcon icon={theme === 'dark' ? Sun03Icon : Moon02Icon} />
                <span>{theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
              </GlassDropdownMenuItem>
              {onOpenConflicts && (
                <GlassDropdownMenuItem onSelect={onOpenConflicts}>
                  <HugeiconsIcon icon={Alert02Icon} />
                  <span>
                    Central de Conflitos
                    {stats.open_conflicts > 0 ? ` (${stats.open_conflicts})` : ''}
                  </span>
                </GlassDropdownMenuItem>
              )}
              {onResetFilters && (
                <GlassDropdownMenuItem onSelect={onResetFilters}>
                  <HugeiconsIcon icon={FilterIcon} />
                  <span>Limpar filtros do mapa</span>
                </GlassDropdownMenuItem>
              )}
              {onOpenShortcuts && (
                <GlassDropdownMenuItem onSelect={onOpenShortcuts}>
                  <HugeiconsIcon icon={CommandIcon} />
                  <span>Atalhos e gestos</span>
                </GlassDropdownMenuItem>
              )}
              <GlassDropdownMenuSeparator />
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
                  <span>
                    {activeByokProvider
                      ? `IA ativa: ${getAiProviderLabel(activeByokProvider)}`
                      : 'Conectar IA (BYOK)'}
                  </span>
                </GlassDropdownMenuItem>
              )}
              <GlassDropdownMenuSeparator />
              <GlassDropdownMenuItem onSelect={onRequestResetDemo}>
                <HugeiconsIcon icon={RefreshIcon} />
                <span>Carregar exemplo (Demo)</span>
              </GlassDropdownMenuItem>
              {onRequestClearWorkspace && stats.total_notes > 0 && (
                <GlassDropdownMenuItem destructive onSelect={onRequestClearWorkspace}>
                  <HugeiconsIcon icon={Delete02Icon} />
                  <span>Limpar grafo (do zero)</span>
                </GlassDropdownMenuItem>
              )}
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </div>
      </header>

      {/* PAINEL CONTEXTUAL FLUTUANTE EM LIQUID GLASS À DIREITA (descolado das bordas) */}
      {panelOpen && (
        <aside
          aria-label={panelTitle || 'Detalhes da nota'}
          className="glass-island-shell glass-drawer-enter absolute top-[76px] right-4 bottom-4 z-30 flex w-[352px] flex-col overflow-hidden rounded-2xl shadow-2xl xl:w-[392px] 2xl:top-[84px] 2xl:right-4 2xl:bottom-4 2xl:w-[432px]"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-6 top-0 z-10 h-px bg-gradient-to-r from-white/60 via-white/25 to-transparent dark:from-white/40 dark:via-white/15 dark:to-transparent"
          />
          {panelTitle && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-foreground/[0.06] px-4 py-2.5 2xl:py-3">
              <h2 className="min-w-0 truncate font-display text-base text-foreground">
                {panelTitle}
              </h2>
              <button
                type="button"
                onClick={onClosePanel}
                aria-label="Fechar painel"
                className="press inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground/55 hover:bg-foreground/[0.07] hover:text-foreground"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
              </button>
            </div>
          )}
          <div className="drawer-scroll min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-5 py-4">
            {panelContent}
          </div>
        </aside>
      )}

      {/* MÉTRICAS DISCRETAS NO CANTO INFERIOR DIREITO (ocultas quando o painel lateral está aberto) */}
      {!panelOpen && stats.total_notes > 0 && (
        <div
          aria-label="Métricas da base"
          className="pointer-events-none absolute right-4 bottom-4 z-20 flex items-center gap-2 font-mono text-[11px] whitespace-nowrap text-foreground/42 select-none tabular-nums"
        >
          <span className="inline-flex items-center gap-1">
            <GlassCounter value={stats.total_notes} className="text-foreground/62" />
            <span>{stats.total_notes === 1 ? 'nota' : 'notas'}</span>
          </span>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1">
            <GlassCounter value={stats.total_connections} className="text-foreground/62" />
            <span>{stats.total_connections === 1 ? 'conexão' : 'conexões'}</span>
          </span>
          {stats.open_conflicts > 0 && (
            <>
              <span aria-hidden>·</span>
              <span className="inline-flex items-center gap-1 text-amber-500/85 dark:text-amber-400/85">
                <GlassCounter value={stats.open_conflicts} />
                <span>{stats.open_conflicts === 1 ? 'conflito' : 'conflitos'}</span>
              </span>
            </>
          )}
          <span aria-hidden>·</span>
          <span>
            {activeByokProvider
              ? getAiProviderLabel(activeByokProvider)
              : stats.is_demo_active
                ? `Demo (${freeNotesRemaining}/${freeNotesLimit} hoje)`
                : 'Gratuito'}
          </span>
        </div>
      )}

      {/* Toast global montado uma única vez na raiz */}
      <GlassToaster
        side="bottom"
        align="end"
        labels={{ less: 'Recolher', clear: 'Limpar' }}
      />
    </div>
  )
}
