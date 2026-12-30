import { memo } from 'react'
import { Handle, Position, useViewportStore, type Node, type NodeProps, type ViewportStore } from '@xyflow/react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  CodeIcon,
  Delete02Icon,
  Edit02Icon,
  LinkSquare02Icon,
  MoreHorizontalIcon,
} from '@hugeicons/core-free-icons'

import { useMindMapHighlight } from '@/components/graph/MindMapHighlightContext'
import type { NodeTier } from '@/components/graph/mindmapLayout'
import { cn } from '@/lib/utils'
import type { NoteRead } from '@/types/api'

export interface ThemeIslandNodeData extends Record<string, unknown> {
  themeName: string
  noteCount: number
  noteIds: string[]
  accentColor: string
}

export type ThemeIslandFlowNode = Node<ThemeIslandNodeData, 'themeIsland'>

export interface NoteCardNodeData extends Record<string, unknown> {
  note: NoteRead
  accentColor: string
  width: number
  degree: number
  tier: NodeTier
}

export type NoteCardFlowNode = Node<NoteCardNodeData, 'noteCard'>

function extractHostname(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

function getCompactPreview(note: NoteRead): string {
  if (note.source_type === 'code') {
    const firstCodeLine = note.content
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0)
    return firstCodeLine || note.summary || note.content
  }
  return note.summary || note.content
}

const selectFarZoom = (s: ViewportStore) => s.transform[2] < 0.62
const selectCloseZoom = (s: ViewportStore) => s.transform[2] >= 1.05

/**
 * Zona de tema editorial (quase invisível, sem "boneca russa"):
 * - Apenas uma zona de luz difusa sutil + rótulo discreto em caixa alta (10.5px, 45% opacidade)
 * - Continua 100% arrastável para mover o grupo inteiro no mapa
 */
export const ThemeIslandNode = memo(function ThemeIslandNode({
  data,
}: NodeProps<ThemeIslandFlowNode>) {
  const farZoom = useViewportStore(selectFarZoom)
  const { hasFocus, focusNodeIds, theme } = useMindMapHighlight()
  const dimmed = hasFocus && !data.noteIds.some((id) => focusNodeIds.has(id))

  const mistAlpha = theme === 'dark' ? '8%' : '12%'
  const formattedCount = String(data.noteCount).padStart(2, '0')

  return (
    <div
      className={cn(
        'glass-theme-zone relative h-full w-full cursor-grab overflow-visible select-none transition-opacity duration-200 ease-[var(--ease-out)] active:cursor-grabbing',
        dimmed ? 'opacity-25' : 'opacity-100',
      )}
    >
      {/* Halo azul radial bem sutil atrás das notas (sem caixa/borda externa) */}
      <span
        aria-hidden
        className="pointer-events-none absolute -inset-6 rounded-[40px]"
        style={{
          background:
            theme === 'dark'
              ? `radial-gradient(ellipse 76% 68% at 50% 56%, rgba(59, 130, 246, 0.09) 0%, rgba(30, 64, 175, 0.035) 48%, transparent 76%), radial-gradient(ellipse 64% 56% at 68% 34%, color-mix(in srgb, ${data.accentColor} ${mistAlpha}, transparent) 0%, transparent 72%)`
              : `radial-gradient(ellipse 76% 68% at 50% 56%, rgba(37, 99, 235, 0.085) 0%, rgba(59, 130, 246, 0.03) 48%, transparent 76%), radial-gradient(ellipse 64% 56% at 68% 34%, color-mix(in srgb, ${data.accentColor} ${mistAlpha}, transparent) 0%, transparent 72%)`,
        }}
      />

      {/* Rótulo editorial solto acima da nota, alinhado exatamente à largura do card (px-5 = ISLAND_PAD_X) */}
      <div className="relative flex items-baseline justify-between gap-3 px-5 pt-2">
        <span
          className={cn(
            'font-sans font-medium leading-snug uppercase transition-opacity duration-200',
            farZoom
              ? 'text-[12px] tracking-[0.14em] text-foreground/65'
              : 'text-[10.5px] tracking-[0.12em] text-foreground/45',
          )}
        >
          {data.themeName}
        </span>
        {!farZoom && (
          <span className="shrink-0 font-sans text-[11px] text-foreground/26 tabular-nums">
            {formattedCount}
          </span>
        )}
      </div>
    </div>
  )
})

const HANDLE_CLASS = '!size-2 !border-0 !bg-transparent !opacity-0 pointer-events-none'

/**
 * Nó em Liquid Glass monocromático com hierarquia por relevância (grau de conexões)
 * e zoom semântico em 3 faixas: longe (mapa limpo), médio (pensamento respira), perto (detalhes).
 */
export const NoteCardNode = memo(function NoteCardNode({
  data,
}: NodeProps<NoteCardFlowNode>) {
  const farZoom = useViewportStore(selectFarZoom)
  const closeZoom = useViewportStore(selectCloseZoom)

  const {
    hasFocus,
    focusNodeIds,
    selectedNoteId,
    openCardMenuId,
    highlightedNoteIds,
    conflictedNodeIds,
    showSummary,
    onToggleCardMenu,
    onEditNote,
    onDeleteNote,
  } = useMindMapHighlight()

  const { note, width, tier } = data
  const isMenuOpen = openCardMenuId === note.id
  const isSelected = note.id === selectedNoteId
  const isRagCited = highlightedNoteIds.has(note.id)
  const isFocusedNeighbor = hasFocus && focusNodeIds.has(note.id)
  const isLit = isSelected || isRagCited || isFocusedNeighbor || isMenuOpen
  const isDimmed = hasFocus && !focusNodeIds.has(note.id) && !isMenuOpen
  const isConflicted = conflictedNodeIds.has(note.id)

  const isCode = note.source_type === 'code'
  const isLink = note.source_type === 'link'
  const isProcessing = note.status === 'pending' || note.status === 'processing'
  const isHub = tier === 'hub'
  const isCompact = tier === 'compact'

  const showDetailLine = closeZoom && showSummary
  const domain = showDetailLine && isLink ? extractHostname(note.source_url) : null
  const preview = showDetailLine ? getCompactPreview(note) : ''

  // De longe: nós periféricos (não-hub e não em foco) viram cápsulas silenciosas e limpas
  const quietDistantPill = farZoom && !isHub && !isLit

  return (
    <div style={{ width }} className={cn('group relative select-none', isMenuOpen && 'z-40')}>
      <div
        className={cn(
          'glass-node-lens cursor-pointer overflow-hidden rounded-[15px] transition-opacity duration-200 ease-[var(--ease-out)]',
          isHub && 'glass-node-lens--hub',
          isCompact && 'glass-node-lens--compact',
          isLit && 'glass-node-lens--lit',
          isConflicted && !isLit && 'glass-node-lens--conflict',
          isProcessing && 'motion-safe:animate-pulse',
          isDimmed
            ? 'opacity-25'
            : isCompact && !isLit
              ? 'opacity-90 hover:opacity-100'
              : 'opacity-100',
        )}
      >
        {/* Handles nas 4 direções para curvas orgânicas saindo de qualquer lado */}
        <Handle id="t-top" type="target" position={Position.Top} className={HANDLE_CLASS} data-glass-skip="" />
        <Handle id="s-top" type="source" position={Position.Top} className={HANDLE_CLASS} data-glass-skip="" />
        <Handle id="t-bottom" type="target" position={Position.Bottom} className={HANDLE_CLASS} data-glass-skip="" />
        <Handle id="s-bottom" type="source" position={Position.Bottom} className={HANDLE_CLASS} data-glass-skip="" />
        <Handle id="t-left" type="target" position={Position.Left} className={HANDLE_CLASS} data-glass-skip="" />
        <Handle id="s-left" type="source" position={Position.Left} className={HANDLE_CLASS} data-glass-skip="" />
        <Handle id="t-right" type="target" position={Position.Right} className={HANDLE_CLASS} data-glass-skip="" />
        <Handle id="s-right" type="source" position={Position.Right} className={HANDLE_CLASS} data-glass-skip="" />

        {/* Reflexo especular fino no topo da nota (ganha leve toque azul translúcido no foco/hub/hover) */}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-4 top-0 h-px transition-opacity duration-200',
            isLit || isHub
              ? 'bg-gradient-to-r from-sky-400/55 via-blue-400/35 to-transparent dark:from-sky-300/60 dark:via-blue-400/35 dark:to-transparent'
              : 'bg-gradient-to-r from-white/60 via-white/28 to-transparent group-hover:from-sky-400/50 group-hover:via-blue-400/30 dark:from-white/48 dark:via-white/20 dark:group-hover:from-sky-300/55 dark:group-hover:via-blue-400/32',
          )}
        />

        <div className="relative flex flex-col justify-center px-5 py-4">
          <div className="flex items-start justify-between gap-2">
            {/* Título da nota como protagonista de maior contraste */}
            <p
              className={cn(
                'min-w-0 flex-1 break-words transition-opacity duration-200',
                isHub
                  ? 'line-clamp-2 text-[14.5px] font-medium leading-snug tracking-[-0.015em] text-foreground'
                  : 'line-clamp-2 text-[13.5px] font-medium leading-snug tracking-[-0.01em] text-foreground/95',
                quietDistantPill && 'opacity-55',
                closeZoom && 'line-clamp-3',
              )}
            >
              {note.title}
            </p>

            {/* Ações discretas + exceções mínimas (código, link externo, conflito âmbar) */}
            <div className="mt-0.5 flex shrink-0 items-center gap-1">
              {isCode && (
                <span
                  aria-label="Trecho de código"
                  data-glass-skip=""
                  className="inline-flex text-foreground/45"
                >
                  <HugeiconsIcon icon={CodeIcon} className="size-3.5" />
                </span>
              )}
              {isLink && (
                <span
                  aria-label="Link externo"
                  data-glass-skip=""
                  className="inline-flex text-foreground/45"
                >
                  <HugeiconsIcon icon={LinkSquare02Icon} className="size-3.5" />
                </span>
              )}
              {isConflicted && (
                <span
                  title="Participa de uma contradição aberta"
                  className="size-1.5 shrink-0 rounded-full bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.75)] dark:bg-amber-400"
                />
              )}
              {isProcessing && (
                <span
                  title="Analisando em segundo plano"
                  className="size-1.5 shrink-0 rounded-full bg-foreground/60"
                />
              )}

              <button
                type="button"
                aria-label={`Opções de ${note.title}`}
                aria-expanded={isMenuOpen}
                data-glass-skip=""
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleCardMenu(isMenuOpen ? null : note.id)
                }}
                className={cn(
                  'nodrag nopan inline-flex size-5 items-center justify-center rounded-full text-foreground/55 transition-[opacity,background-color,color] duration-150 hover:bg-foreground/10 hover:text-foreground',
                  isMenuOpen
                    ? 'bg-foreground/12 text-foreground opacity-100'
                    : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
                )}
              >
                <HugeiconsIcon icon={MoreHorizontalIcon} className="size-3.5" />
              </button>
            </div>
          </div>

          {/* Zoom próximo: prévia confortável em até 2 linhas (nunca cortada em 1 linha só) */}
          {closeZoom && showSummary && (domain || preview) && (
            <p
              className={cn(
                'mt-1.5 line-clamp-2 text-[11.5px] leading-relaxed text-foreground/52',
                isCode && 'font-mono text-[10.5px] text-foreground/58',
                isLink && domain && 'line-clamp-1 font-mono text-[10.5px] text-foreground/48',
              )}
            >
              {isLink && domain ? domain : preview}
            </p>
          )}
        </div>
      </div>

      {/* Menu rápido em vidro do card: Editar e Excluir diretamente */}
      {isMenuOpen && (
        <div
          role="menu"
          aria-label={`Ações de ${note.title}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan glass-node-lens glass-node-lens--lit absolute top-full right-0 z-50 mt-1.5 flex min-w-[144px] flex-col gap-0.5 rounded-2xl p-1.5 shadow-xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onToggleCardMenu(null)
              onEditNote(note.id)
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium text-foreground transition-colors hover:bg-foreground/10"
          >
            <HugeiconsIcon icon={Edit02Icon} className="size-3.5 shrink-0 text-foreground/75" />
            <span>Editar ideia</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onToggleCardMenu(null)
              onDeleteNote(note)
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium text-red-600 transition-colors hover:bg-red-500/12 dark:text-red-400"
          >
            <HugeiconsIcon icon={Delete02Icon} className="size-3.5 shrink-0" />
            <span>Excluir ideia</span>
          </button>
        </div>
      )}
    </div>
  )
})
