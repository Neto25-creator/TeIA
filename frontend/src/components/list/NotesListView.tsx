import { useMemo, useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { CodeIcon, LinkSquare02Icon } from '@hugeicons/core-free-icons'

import { getNoteAccentColor } from '@/components/graph/mindmapLayout'
import type { AppTheme } from '@/hooks/useTheme'
import { cn } from '@/lib/utils'
import type { ConnectionRead, NoteRead } from '@/types/api'

export type NotesListMode = 'theme' | 'recent' | 'connected'

export interface NotesListViewProps {
  notes: NoteRead[]
  edges: ConnectionRead[]
  conflictedNodeIds: Set<string>
  theme: AppTheme
  selectedNoteId: string | null
  activeThemeFilter: string | null
  onClearThemeFilter: () => void
  onSelectNote: (noteId: string) => void
}

const MODE_OPTIONS: readonly { value: NotesListMode; label: string }[] = [
  { value: 'theme', label: 'Por tema' },
  { value: 'recent', label: 'Recentes' },
  { value: 'connected', label: 'Mais conectadas' },
]

function getNotePreviewLine(note: NoteRead): string {
  if (note.summary && note.summary.trim()) {
    return note.summary.trim()
  }
  const firstLine = note.content
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  return firstLine || note.content.trim()
}

function formatLinksCount(count: number): string {
  if (count === 0) return 'solta'
  if (count === 1) return '1 elo'
  return `${count} elos`
}

/**
 * Visualização em lista minimalista + Liquid Glass (estilo Linear / Raycast):
 * - 1 coluna centralizada (max-w-[740px]) alinhada sob a barra Spotlight
 * - Bloco único translúcido com divisórias sutis (1px a 6% de opacidade)
 * - 2 linhas reais por item, sem ruído (sem tag TEXT nem badge Conectada)
 * - Agrupamento nativo por tema, recentes ou mais conectadas
 */
export function NotesListView({
  notes,
  edges,
  conflictedNodeIds,
  theme,
  selectedNoteId,
  activeThemeFilter,
  onClearThemeFilter,
  onSelectNote,
}: NotesListViewProps) {
  const [mode, setMode] = useState<NotesListMode>('theme')

  const degreeById = useMemo(() => {
    const counts = new Map<string, number>()
    for (const edge of edges) {
      counts.set(edge.source_note_id, (counts.get(edge.source_note_id) ?? 0) + 1)
      counts.set(edge.target_note_id, (counts.get(edge.target_note_id) ?? 0) + 1)
    }
    return counts
  }, [edges])

  const groupedByTheme = useMemo(() => {
    const buckets = new Map<string, NoteRead[]>()
    for (const note of notes) {
      const key = (note.primary_theme || 'Sem tema').trim() || 'Sem tema'
      const list = buckets.get(key)
      if (list) list.push(note)
      else buckets.set(key, [note])
    }
    return [...buckets.entries()]
      .map(([themeName, items]) => ({
        themeName,
        accentColor: getNoteAccentColor(items[0], 'theme', theme),
        items: [...items].sort((a, b) => {
          const degDiff = (degreeById.get(b.id) ?? 0) - (degreeById.get(a.id) ?? 0)
          if (degDiff !== 0) return degDiff
          return Date.parse(b.updated_at) - Date.parse(a.updated_at)
        }),
      }))
      .sort((a, b) => b.items.length - a.items.length || a.themeName.localeCompare(b.themeName))
  }, [notes, theme, degreeById])

  const sortedFlat = useMemo(() => {
    const copy = [...notes]
    if (mode === 'connected') {
      return copy.sort((a, b) => {
        const degDiff = (degreeById.get(b.id) ?? 0) - (degreeById.get(a.id) ?? 0)
        if (degDiff !== 0) return degDiff
        return Date.parse(b.updated_at) - Date.parse(a.updated_at)
      })
    }
    return copy.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  }, [notes, mode, degreeById])

  const renderRow = (note: NoteRead, showThemeTag: boolean) => {
    const degree = degreeById.get(note.id) ?? 0
    const isConflicted = conflictedNodeIds.has(note.id)
    const isIsolated = degree === 0
    const isProcessing = note.status === 'pending' || note.status === 'processing'
    const isSelected = selectedNoteId === note.id
    const preview = getNotePreviewLine(note)
    const themeLabel = (note.primary_theme || 'Sem tema').trim() || 'Sem tema'
    const conceptsLine = note.concepts.slice(0, 3).join(' · ')

    return (
      <button
        key={note.id}
        type="button"
        onClick={() => onSelectNote(note.id)}
        aria-current={isSelected ? 'true' : undefined}
        className={cn(
          'group relative flex w-full cursor-pointer flex-col gap-1 px-4 py-3 text-left transition-colors duration-150 focus-visible:z-10',
          isSelected
            ? 'bg-foreground/[0.075]'
            : 'hover:bg-foreground/[0.045] active:bg-foreground/[0.065]',
        )}
      >
        {/* Linha 1: Título + exceção mínima à esquerda | Tema discreto + elos à direita */}
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {isConflicted ? (
              <span
                title="Participa de uma contradição aberta"
                className="size-1.5 shrink-0 rounded-full bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.75)] dark:bg-amber-400"
              />
            ) : isProcessing ? (
              <span
                title="Analisando em segundo plano"
                className="size-1.5 shrink-0 rounded-full bg-foreground/55 motion-safe:animate-pulse"
              />
            ) : isIsolated ? (
              <span
                title="Nota ainda sem conexões"
                className="size-1.5 shrink-0 rounded-full border border-foreground/35 bg-transparent"
              />
            ) : null}

            {note.source_type === 'code' && (
              <span aria-label="Trecho de código" className="inline-flex shrink-0 text-foreground/45">
                <HugeiconsIcon icon={CodeIcon} className="size-3.5" />
              </span>
            )}
            {note.source_type === 'link' && (
              <span aria-label="Link externo" className="inline-flex shrink-0 text-foreground/45">
                <HugeiconsIcon icon={LinkSquare02Icon} className="size-3.5" />
              </span>
            )}

            <span className="min-w-0 truncate text-[14px] font-medium tracking-[-0.01em] text-foreground/94 group-hover:text-foreground">
              {note.title}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 text-[11.5px] whitespace-nowrap">
            {showThemeTag && (
              <span className="hidden max-w-[140px] truncate text-foreground/45 sm:inline">
                {themeLabel}
              </span>
            )}
            <span
              className={cn(
                'font-mono text-[11px] tabular-nums',
                isIsolated ? 'text-foreground/35' : 'text-foreground/52',
              )}
            >
              {formatLinksCount(degree)}
            </span>
          </div>
        </div>

        {/* Linha 2: Prévia em 1 linha + conceitos discretos sem borda */}
        <div className="flex min-w-0 items-center justify-between gap-4">
          <p className="min-w-0 flex-1 truncate text-[12.5px] leading-snug text-foreground/52">
            {preview}
          </p>
          {conceptsLine && (
            <span className="hidden max-w-[200px] shrink-0 truncate font-mono text-[10.5px] text-foreground/34 md:inline">
              {conceptsLine}
            </span>
          )}
        </div>
      </button>
    )
  }

  return (
    <div className="flex h-full w-full justify-center overflow-x-hidden overflow-y-auto px-4 pt-20 pb-14 sm:px-6">
      <div className="flex w-full max-w-[740px] min-w-0 flex-col gap-4">
        {/* Barrinha sutil no topo da coluna: Por tema · Recentes · Mais conectadas */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div
            role="tablist"
            aria-label="Organização da lista de notas"
            className="inline-flex items-center gap-1"
          >
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(opt.value)}
                  className={cn(
                    'press cursor-pointer rounded-full px-2.5 py-1 text-[12.5px] transition-colors',
                    active
                      ? 'bg-foreground/[0.09] font-medium text-foreground'
                      : 'text-foreground/50 hover:bg-foreground/[0.04] hover:text-foreground/80',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2">
            {activeThemeFilter && (
              <button
                type="button"
                onClick={onClearThemeFilter}
                className="press max-w-[220px] truncate rounded-full border border-border-strong/70 bg-surface/65 px-2.5 py-0.5 font-mono text-[11px] text-foreground/75 hover:text-foreground"
              >
                {activeThemeFilter} ×
              </button>
            )}
            <span className="font-mono text-[11px] text-foreground/40 tabular-nums">
              {notes.length} {notes.length === 1 ? 'nota' : 'notas'}
            </span>
          </div>
        </div>

        {notes.length === 0 ? (
          <div className="glass-island-shell rounded-2xl px-6 py-12 text-center">
            <p className="text-body-sm text-foreground/60">
              Nenhuma nota corresponde aos filtros atuais.
            </p>
          </div>
        ) : mode === 'theme' ? (
          <div className="flex flex-col gap-5">
            {groupedByTheme.map((group) => (
              <section key={group.themeName} className="flex min-w-0 flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 px-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden
                      className="size-1.5 shrink-0 rounded-full opacity-80"
                      style={{ backgroundColor: group.accentColor }}
                    />
                    <h2 className="truncate font-display text-[12.5px] tracking-tight text-foreground/68">
                      {group.themeName}
                    </h2>
                  </div>
                  <span className="font-mono text-[10.5px] text-foreground/35 tabular-nums">
                    {group.items.length}
                  </span>
                </div>

                <div
                  data-glass-skip=""
                  className="glass-island-shell relative overflow-hidden rounded-2xl divide-y divide-foreground/[0.06]"
                >
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-white/55 via-white/20 to-transparent dark:from-white/35 dark:via-white/12 dark:to-transparent"
                  />
                  {group.items.map((note) => renderRow(note, false))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div
            data-glass-skip=""
            className="glass-island-shell relative overflow-hidden rounded-2xl divide-y divide-foreground/[0.06]"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-white/55 via-white/20 to-transparent dark:from-white/35 dark:via-white/12 dark:to-transparent"
            />
            {sortedFlat.map((note) => renderRow(note, true))}
          </div>
        )}
      </div>
    </div>
  )
}
