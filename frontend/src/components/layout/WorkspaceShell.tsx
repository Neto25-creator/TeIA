import { useMemo, type ReactNode } from 'react'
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
 * - Barra superior em linha única de 48px (GlassSearch + controles size="lg")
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
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-background text-foreground">
      {/* BARRA SUPERIOR — altura única de 48px para todos os controles irmãos */}
      <header className="relative z-40 flex items-center justify-between gap-3 overflow-visible border-b border-border bg-background/95 px-4 py-2.5">
        {/* Esquerda: Marca + Badge Demo (1 palavra) + Métricas com tambor GlassCounter */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="font-display text-lg tracking-tight whitespace-nowrap text-foreground">
              Mapa Mental Vivo
            </span>
            {stats.is_demo_active && <GlassBadge>Demo</GlassBadge>}
          </div>

          <div
            aria-label="Métricas da base"
            className="hidden items-center gap-3 border-l border-border pl-3 font-mono text-caption text-muted-foreground xl:flex"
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

        {/* Centro: GlassSearch (48px) com 3 camadas nativas */}
        <div className="relative z-50 flex flex-1 justify-center px-1">
          <GlassSearch
            label="Buscar notas, temas ou perguntar à memória"
            placeholder="Buscar notas ou perguntar à IA…"
            layers={searchLayers}
            layersAfter={1200}
            onAction={handleSearchAction}
            empty="Nenhum registro encontrado na memória."
            className="w-[min(460px,34vw)] min-w-[200px]"
          />
        </div>

        {/* Direita: Controles alinhados em 48px (size="lg") com gap-2 mínimo anti-fusão */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden md:block">
            <GlassTabs<WorkspaceView>
              aria-label="Visões da rede de conhecimento"
              size="lg"
              value={activeView}
              onValueChange={onViewChange}
              options={VIEW_OPTIONS}
            />
          </div>

          {onOpenAskPanel && (
            <GlassButton
              size="lg"
              material="tinted"
              className="hidden bg-muted text-foreground sm:inline-flex"
              icon={<HugeiconsIcon icon={SparklesIcon} />}
              onClick={onOpenAskPanel}
            >
              Perguntar
            </GlassButton>
          )}

          <GlassButton
            size="lg"
            material="tinted"
            className="bg-brand text-white"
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
      <div className="relative flex min-h-0 gap-3 p-3">
        <main className="stage-dot-grid relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-border">
          {/* Abas compactas em mobile */}
          <div className="flex justify-center p-3 md:hidden">
            <GlassTabs<WorkspaceView>
              aria-label="Visões da rede de conhecimento"
              size="md"
              value={activeView}
              onValueChange={onViewChange}
              options={VIEW_OPTIONS}
            />
          </div>
          {stageContent}
        </main>

        {/* Painel Lateral Direito — superfície plana (--surface), nunca envolto em GlassCard */}
        {panelOpen && (
          <aside
            aria-label={panelTitle || 'Painel contextual'}
            className={cn(
              'fixed inset-y-3 right-3 z-40 flex w-[min(380px,calc(100vw-24px))] flex-col rounded-2xl border border-border bg-surface shadow-xl transition-transform duration-200 ease-[var(--ease-drawer)]',
              'lg:static lg:z-auto lg:w-[380px] lg:shrink-0 lg:shadow-none',
            )}
          >
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 className="truncate font-display text-base text-foreground">
                {panelTitle || 'Detalhes'}
              </h2>
              <button
                type="button"
                onClick={onClosePanel}
                aria-label="Fechar painel"
                className="press inline-flex size-8 items-center justify-center rounded-lg border border-transparent text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">{panelContent}</div>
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
