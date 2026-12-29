import { ConnectionTypeIndicator } from '@/components/common/StatusIndicator'
import { GlassButton } from '@/components/liquid-glass'
import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionTrigger,
} from '@/components/liquid-glass/glass-accordion'
import type { ConflictResolution, ConnectionRead, NoteRead } from '@/types/api'

export interface ConflictsViewProps {
  conflicts: ConnectionRead[]
  notesById: Map<string, NoteRead>
  resolvingId: string | null
  onResolve: (connectionId: string, resolution: ConflictResolution) => void
  onInspectNote: (noteId: string) => void
}

/**
 * Central de Contradições (F08, F11) usando GlassAccordion sobre o palco .stage-dot-grid.
 * Segue estritamente a regra do kit: sem classes rounded-*, my-* ou h-* em GlassAccordionItem.
 */
export function ConflictsView({
  conflicts,
  notesById,
  resolvingId,
  onResolve,
  onInspectNote,
}: ConflictsViewProps) {
  if (conflicts.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="font-display text-title text-foreground">
          Nenhuma contradição em aberto
        </h1>
        <p className="max-w-md text-body-sm text-muted-foreground">
          Quando uma nova anotação entrar em conflito direto com uma decisão anterior, o alerta
          aparecerá aqui para você decidir como resolver.
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-4 overflow-x-hidden overflow-y-auto p-5 pt-12 2xl:pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h1 className="font-display text-title text-foreground">
            Central de Contradições ({conflicts.length})
          </h1>
          <p className="text-body-sm text-muted-foreground">
            Compare as duas ideias conflitantes e escolha a resolução que melhor reflete seu
            entendimento atual.
          </p>
        </div>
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

          return (
            <GlassAccordionItem key={conflict.id} value={conflict.id}>
              <GlassAccordionTrigger>
                <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 pr-3 text-left">
                  <span className="min-w-0 flex-1 break-words font-medium text-body-sm text-foreground">
                    {source?.title ?? conflict.source_note_id}{' '}
                    <span className="text-muted-foreground">vs.</span>{' '}
                    {target?.title ?? conflict.target_note_id}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-2">
                    <ConnectionTypeIndicator type="contradiction" />
                    <span className="font-mono text-micro text-muted-foreground tabular-nums">
                      {Math.round(conflict.confidence * 100)}%
                    </span>
                  </span>
                </div>
              </GlassAccordionTrigger>

              <GlassAccordionContent>
                <div className="flex min-w-0 flex-col gap-4 pt-1">
                  <p className="break-words rounded-xl border border-kind-removed/30 bg-kind-removed/10 p-3 text-body-sm text-foreground">
                    {conflict.justification}
                  </p>

                  <div className="grid min-w-0 gap-3 xl:grid-cols-2">
                    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface/80 p-3.5">
                      <span className="font-mono text-micro uppercase text-muted-foreground">
                        Nota A (anterior)
                      </span>
                      <button
                        type="button"
                        onClick={() => onInspectNote(conflict.source_note_id)}
                        className="press break-words text-left font-medium text-body-sm text-foreground hover:text-brand"
                      >
                        {source?.title ?? conflict.source_note_id}
                      </button>
                      <p className="break-words [overflow-wrap:anywhere] text-caption leading-relaxed text-muted-foreground">
                        {source?.summary || source?.content}
                      </p>
                    </div>

                    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface/80 p-3.5">
                      <span className="font-mono text-micro uppercase text-muted-foreground">
                        Nota B (posterior)
                      </span>
                      <button
                        type="button"
                        onClick={() => onInspectNote(conflict.target_note_id)}
                        className="press break-words text-left font-medium text-body-sm text-foreground hover:text-brand"
                      >
                        {target?.title ?? conflict.target_note_id}
                      </button>
                      <p className="break-words [overflow-wrap:anywhere] text-caption leading-relaxed text-muted-foreground">
                        {target?.summary || target?.content}
                      </p>
                    </div>
                  </div>

                  {/* Ações F11 em linha única de 40px (size="md") com gap-2 mínimo anti-fusão */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <GlassButton
                      size="md"
                      material="tinted"
                      className="bg-brand text-white"
                      disabled={busy}
                      onClick={() => onResolve(conflict.id, 'resolved_evolution')}
                    >
                      Mudei de ideia
                    </GlassButton>
                    <GlassButton
                      size="md"
                      material="tinted"
                      className="bg-muted text-foreground"
                      disabled={busy}
                      onClick={() => onResolve(conflict.id, 'resolved_context')}
                    >
                      Contextos diferentes
                    </GlassButton>
                    <GlassButton
                      size="md"
                      material="tinted"
                      className="bg-muted text-kind-removed"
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
