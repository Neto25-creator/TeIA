import { useState } from 'react'

import { apiClient } from '@/api/client'
import { GlassButton } from '@/components/liquid-glass'
import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionTrigger,
} from '@/components/liquid-glass/glass-accordion'
import { cn } from '@/lib/utils'
import type {
  ConflictAdviceResponse,
  ConflictResolution,
  ConnectionRead,
  NoteRead,
} from '@/types/api'

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(iso))
  } catch {
    return ''
  }
}

export interface ConflictsViewProps {
  conflicts: ConnectionRead[]
  notesById: Map<string, NoteRead>
  resolvingId: string | null
  onResolve: (
    connectionId: string,
    resolution: ConflictResolution,
    chosenNoteId?: string,
  ) => void
  onInspectNote: (noteId: string) => void
  onRequestAdvice?: (connectionId: string) => Promise<ConflictAdviceResponse>
}

/**
 * Tela de Conflitos em estética Editorial + Liquid Glass:
 * - Cabeçalho enxuto ("Conflitos" + contador discreto, sem subtítulo instrucional)
 * - Barra do item sem redundância (tema + data; confiança apenas no tooltip)
 * - Resumo direto no vidro com linha vertical âmbar de 2px (sem alert box rosa)
 * - Botões neutros em Liquid Glass iluminando no hover
 */
export function ConflictsView({
  conflicts,
  notesById,
  resolvingId,
  onResolve,
  onInspectNote,
  onRequestAdvice,
}: ConflictsViewProps) {
  const [adviceByConflict, setAdviceByConflict] = useState<Record<string, ConflictAdviceResponse>>(
    {},
  )
  const [advisingId, setAdvisingId] = useState<string | null>(null)
  const [adviceErrors, setAdviceErrors] = useState<Record<string, string>>({})

  const handleAskAdvice = async (connectionId: string) => {
    setAdvisingId(connectionId)
    setAdviceErrors((prev) => {
      const next = { ...prev }
      delete next[connectionId]
      return next
    })
    try {
      const fetcher = onRequestAdvice ?? apiClient.adviseConflict
      const result = await fetcher(connectionId)
      setAdviceByConflict((prev) => ({ ...prev, [connectionId]: result }))
    } catch (err) {
      setAdviceErrors((prev) => ({
        ...prev,
        [connectionId]:
          err instanceof Error
            ? err.message
            : 'Não foi possível consultar a IA para este conflito.',
      }))
    } finally {
      setAdvisingId((prev) => (prev === connectionId ? null : prev))
    }
  }

  if (conflicts.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="font-display text-title text-foreground">Nenhum conflito em aberto</h1>
        <p className="max-w-sm text-body-sm text-foreground/50">
          Suas notas estão coerentes entre si no momento.
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-[min(860px,92%)] flex-col gap-5 overflow-x-hidden overflow-y-auto px-6 pt-22 pb-14">
      {/* Cabeçalho enxuto: apenas Conflitos + contador discreto */}
      <div className="flex items-baseline gap-2.5 px-1">
        <h1 className="font-display text-[22px] tracking-tight text-foreground">Conflitos</h1>
        <span className="font-mono text-[13px] text-foreground/42 tabular-nums">
          {conflicts.length}
        </span>
      </div>

      <GlassAccordion
        variant="tiles"
        defaultValue={[conflicts[0].id]}
        className="w-full min-w-0"
      >
        {conflicts.map((conflict) => {
          const source = notesById.get(conflict.source_note_id)
          const target = notesById.get(conflict.target_note_id)
          const busy = resolvingId === conflict.id
          const advising = advisingId === conflict.id
          const advice = adviceByConflict[conflict.id]
          const adviceError = adviceErrors[conflict.id]

          const recommendsA = advice?.recommended_option === 'A'
          const recommendsB = advice?.recommended_option === 'B'
          const recommendsBoth = advice?.recommended_option === 'both'

          const themeLabel =
            source?.primary_theme || target?.primary_theme || 'Decisão em aberto'
          const dateLabel = formatShortDate(conflict.created_at)
          const confidenceTooltip = `${Math.round(conflict.confidence * 100)}% de confiança`

          return (
            <GlassAccordionItem key={conflict.id} value={conflict.id}>
              <GlassAccordionTrigger>
                <div
                  title={confidenceTooltip}
                  className="flex w-full min-w-0 items-center justify-between gap-3 pr-3 text-left"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden
                      className="size-1.5 shrink-0 rounded-full bg-amber-500/90 shadow-[0_0_6px_rgba(245,158,11,0.55)] dark:bg-amber-400/90"
                    />
                    <span className="truncate text-[13.5px] font-medium text-foreground/86">
                      {themeLabel}
                    </span>
                  </div>
                  {dateLabel && (
                    <span className="shrink-0 font-mono text-[11px] text-foreground/38 tabular-nums">
                      {dateLabel}
                    </span>
                  )}
                </div>
              </GlassAccordionTrigger>

              <GlassAccordionContent>
                <div className="flex min-w-0 flex-col gap-5 pt-1">
                  {/* Resumo direto na superfície de vidro com linha vertical âmbar de 2px */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-l-2 border-amber-500/45 pl-3.5">
                    <p className="min-w-0 flex-1 break-words text-[14px] leading-relaxed text-foreground/82">
                      {conflict.justification}
                    </p>
                    <GlassButton
                      size="sm"
                      material="clear"
                      disabled={busy || advising}
                      onClick={() => void handleAskAdvice(conflict.id)}
                      className="shrink-0"
                    >
                      {advising
                        ? 'Analisando projeto…'
                        : advice
                          ? 'Reavaliar com IA'
                          : 'Pedir ajuda da IA'}
                    </GlassButton>
                  </div>

                  {adviceError && (
                    <p
                      role="alert"
                      className="border-l-2 border-amber-500/60 pl-3 text-caption text-amber-600 dark:text-amber-300"
                    >
                      {adviceError}
                    </p>
                  )}

                  {advice && (
                    <div className="flex min-w-0 flex-col gap-2 border-l-2 border-foreground/25 pl-3.5">
                      <span className="text-[11.5px] font-medium tracking-wide text-foreground/55">
                        Parecer da IA ·{' '}
                        <span className="text-foreground">
                          {recommendsA
                            ? 'Melhor caminho: Opção A'
                            : recommendsB
                              ? 'Melhor caminho: Opção B'
                              : 'Manter ambas (contextos diferentes)'}
                        </span>
                      </span>
                      <p className="break-words text-[13.5px] leading-relaxed text-foreground/85">
                        {advice.reasoning}
                      </p>
                      {advice.tradeoffs && (
                        <p className="break-words text-[12.5px] text-foreground/55">
                          <span className="font-medium text-foreground/75">Ponto de atenção:</span>{' '}
                          {advice.tradeoffs}
                        </p>
                      )}
                      {advice.supporting_notes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[11.5px] text-foreground/48">
                          <span>Baseado em:</span>
                          {advice.supporting_notes.map((ref) => (
                            <button
                              key={ref.id}
                              type="button"
                              onClick={() => onInspectNote(ref.id)}
                              className="press max-w-[220px] cursor-pointer truncate underline decoration-foreground/20 underline-offset-2 hover:text-foreground"
                            >
                              {ref.title}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Comparação lado a lado: Opção A vs Opção B */}
                  <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
                    <div
                      className={cn(
                        'flex min-w-0 flex-col justify-between gap-4 rounded-2xl border bg-foreground/[0.025] p-4 transition-colors',
                        recommendsA
                          ? 'border-foreground/28 bg-foreground/[0.05]'
                          : 'border-foreground/[0.08]',
                      )}
                    >
                      <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10.5px] tracking-wide uppercase text-foreground/42">
                            Opção A
                          </span>
                          {recommendsA && (
                            <span className="text-[11px] font-medium text-foreground/85">
                              Recomendada pela IA
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onInspectNote(conflict.source_note_id)}
                          className="press cursor-pointer break-words text-left text-[15px] font-medium text-foreground hover:opacity-80"
                        >
                          {source?.title ?? conflict.source_note_id}
                        </button>
                        <p className="break-words [overflow-wrap:anywhere] text-[13px] leading-relaxed text-foreground/58">
                          {source?.summary || source?.content}
                        </p>
                      </div>
                      <GlassButton
                        size="sm"
                        material={recommendsA ? 'tinted' : 'clear'}
                        className={cn(
                          '!w-full transition-colors',
                          recommendsA
                            ? 'bg-neutral-900 text-white dark:bg-white/92 dark:text-neutral-950'
                            : 'hover:bg-white/85 hover:text-neutral-950 dark:hover:bg-white/18 dark:hover:text-white',
                        )}
                        disabled={busy}
                        onClick={() =>
                          onResolve(conflict.id, 'resolved_evolution', conflict.source_note_id)
                        }
                      >
                        Seguir com Opção A
                      </GlassButton>
                    </div>

                    <div
                      className={cn(
                        'flex min-w-0 flex-col justify-between gap-4 rounded-2xl border bg-foreground/[0.025] p-4 transition-colors',
                        recommendsB
                          ? 'border-foreground/28 bg-foreground/[0.05]'
                          : 'border-foreground/[0.08]',
                      )}
                    >
                      <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10.5px] tracking-wide uppercase text-foreground/42">
                            Opção B
                          </span>
                          {recommendsB && (
                            <span className="text-[11px] font-medium text-foreground/85">
                              Recomendada pela IA
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onInspectNote(conflict.target_note_id)}
                          className="press cursor-pointer break-words text-left text-[15px] font-medium text-foreground hover:opacity-80"
                        >
                          {target?.title ?? conflict.target_note_id}
                        </button>
                        <p className="break-words [overflow-wrap:anywhere] text-[13px] leading-relaxed text-foreground/58">
                          {target?.summary || target?.content}
                        </p>
                      </div>
                      <GlassButton
                        size="sm"
                        material={recommendsB ? 'tinted' : 'clear'}
                        className={cn(
                          '!w-full transition-colors',
                          recommendsB
                            ? 'bg-neutral-900 text-white dark:bg-white/92 dark:text-neutral-950'
                            : 'hover:bg-white/85 hover:text-neutral-950 dark:hover:bg-white/18 dark:hover:text-white',
                        )}
                        disabled={busy}
                        onClick={() =>
                          onResolve(conflict.id, 'resolved_evolution', conflict.target_note_id)
                        }
                      >
                        Seguir com Opção B
                      </GlassButton>
                    </div>
                  </div>

                  {/* Ações secundárias enxutas em harmonia monocromática */}
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-foreground/[0.06] pt-3">
                    <GlassButton
                      size="sm"
                      material={recommendsBoth ? 'tinted' : 'clear'}
                      className={cn(
                        recommendsBoth &&
                          'bg-neutral-900 text-white dark:bg-white/92 dark:text-neutral-950',
                      )}
                      disabled={busy}
                      onClick={() => onResolve(conflict.id, 'resolved_context')}
                    >
                      Contextos diferentes
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      material="clear"
                      className="text-foreground/60 hover:text-amber-500 dark:hover:text-amber-400"
                      disabled={busy}
                      onClick={() => onResolve(conflict.id, 'dismissed')}
                    >
                      Falso alerta
                    </GlassButton>
                  </div>
                </div>
              </GlassAccordionContent>
            </GlassAccordionItem>
          )
        })}
      </GlassAccordion>
    </div>
  )
}
