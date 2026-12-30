import { useEffect, useState } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Copy01Icon,
  Delete02Icon,
  Edit02Icon,
  LinkSquare02Icon,
  MoreHorizontalIcon,
  RefreshIcon,
} from '@hugeicons/core-free-icons'

import { NoteComposerArea } from '@/components/capture/NoteComposerArea'
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
} from '@/components/liquid-glass'
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator,
  GlassDropdownMenuTrigger,
} from '@/components/liquid-glass/glass-dropdown-menu'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { toast } from '@/components/liquid-glass/glass-toast'
import {
  useDeleteConnectionMutation,
  useNoteDetailQuery,
  useReprocessNoteMutation,
  useUpdateConnectionMutation,
  useUpdateNoteMutation,
} from '@/hooks/useGraphData'
import { cn } from '@/lib/utils'
import type { ConnectionType, NoteDetail } from '@/types/api'

function isSafeExternalUrl(url: string | null): url is string {
  if (!url) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

const CONNECTION_META: Record<ConnectionType, { symbol: string; label: string }> = {
  complement: { symbol: '↔', label: 'Correlação' },
  thematic: { symbol: '◦', label: 'Afinidade' },
  evolution: { symbol: '↗', label: 'Evolução' },
  contradiction: { symbol: '!', label: 'Contradição' },
}

function shouldShowSynthesis(content: string, summary: string | null): boolean {
  const cleanSummary = (summary || '').trim()
  const cleanContent = content.trim()
  if (!cleanSummary) return false
  // Se a nota já é curta (1 frase), não duplica o texto com bloco de síntese
  if (cleanContent.length <= 160) return false
  if (cleanSummary.toLowerCase() === cleanContent.toLowerCase()) return false
  return true
}

export interface NoteInspectorPanelProps {
  noteId: string
  startInEditMode?: boolean
  onNavigateToNote: (noteId: string) => void
  onSelectTheme: (themeName: string) => void
  onRequestDeleteNote: (note: NoteDetail) => void
  onOpenConflicts: () => void
  onClose?: () => void
  showViewInGraph?: boolean
  onViewInGraph?: () => void
}

/**
 * Detalhamento da nota em estética Editorial + Liquid Glass:
 * - Topo limpo em 1 linha (tema discreto à esquerda; ícones leves à direita)
 * - Conteúdo direto na superfície (sem caixas fechadas)
 * - Síntese em estilo citação só para notas longas
 * - Conexões monocromáticas separadas por divisórias 1px (6%), com 1 única cor suave só para conflitos
 */
export function NoteInspectorPanel({
  noteId,
  startInEditMode = false,
  onNavigateToNote,
  onSelectTheme,
  onRequestDeleteNote,
  onOpenConflicts,
  onClose,
  showViewInGraph = false,
  onViewInGraph,
}: NoteInspectorPanelProps) {
  const detailQuery = useNoteDetailQuery(noteId)
  const updateNoteMutation = useUpdateNoteMutation()
  const reprocessMutation = useReprocessNoteMutation()
  const updateConnMutation = useUpdateConnectionMutation()
  const deleteConnMutation = useDeleteConnectionMutation()

  const [isEditing, setIsEditing] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')

  useEffect(() => {
    setIsEditing(false)
  }, [noteId])

  useEffect(() => {
    if (startInEditMode && detailQuery.data && detailQuery.data.id === noteId) {
      setEditTitle(detailQuery.data.title)
      setEditContent(detailQuery.data.content)
      setIsEditing(true)
    }
  }, [startInEditMode, detailQuery.data, noteId])

  if (detailQuery.isPending) {
    return <p className="py-2 text-body-sm text-foreground/45">Carregando nota…</p>
  }

  const detail = detailQuery.data
  if (!detail) {
    return <p className="py-2 text-body-sm text-foreground/45">Nota não encontrada.</p>
  }

  const startEditing = () => {
    setEditTitle(detail.title)
    setEditContent(detail.content)
    setIsEditing(true)
  }

  const saveEdit = async () => {
    if (!editTitle.trim() || !editContent.trim()) {
      toast.warning('Preencha título e conteúdo para salvar.')
      return
    }
    try {
      await updateNoteMutation.mutateAsync({
        noteId: detail.id,
        payload: {
          title: editTitle.trim(),
          content: editContent.trim(),
        },
      })
      setIsEditing(false)
      toast.success('Nota atualizada', {
        description: 'Alterações de conteúdo acionam reavaliação automática das conexões.',
      })
    } catch (err) {
      toast.error('Erro ao atualizar nota', {
        description: err instanceof Error ? err.message : 'Tente novamente.',
      })
    }
  }

  const handleReprocess = () => {
    reprocessMutation.mutate(detail.id, {
      onSuccess: () => {
        toast.info('Nota reenfileirada', {
          description: 'A IA vai reanalisar o conteúdo e atualizar conexões.',
        })
      },
      onError: (err) => {
        toast.error('Falha ao reprocessar', {
          description: err instanceof Error ? err.message : 'Tente novamente.',
        })
      },
    })
  }

  const handleCopyContent = async () => {
    try {
      await navigator.clipboard.writeText(detail.content)
      toast.success('Conteúdo copiado')
    } catch {
      toast.error('Não foi possível copiar para a área de transferência.')
    }
  }

  const isProcessing = detail.status === 'pending' || detail.status === 'processing'
  const showSynthesis = shouldShowSynthesis(detail.content, detail.summary)

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Topo em 1 linha só: tema discreto à esquerda | ícones leves (Ver no grafo, ⋯, ×) à direita */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {detail.primary_theme ? (
            <button
              type="button"
              onClick={() => onSelectTheme(detail.primary_theme!)}
              className="press min-w-0 truncate text-[12.5px] text-foreground/52 hover:text-foreground/82"
            >
              {detail.primary_theme}
            </button>
          ) : (
            <span className="truncate text-[12.5px] text-foreground/40">Sem tema</span>
          )}
          {isProcessing && (
            <span
              title="Analisando em segundo plano"
              className="size-1.5 shrink-0 rounded-full bg-foreground/55 motion-safe:animate-pulse"
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {showViewInGraph && onViewInGraph && (
            <button
              type="button"
              onClick={onViewInGraph}
              title="Ver esta nota no grafo"
              className="press inline-flex h-7 cursor-pointer items-center rounded-full border border-foreground/10 bg-foreground/[0.05] px-2.5 text-[11.5px] font-medium text-foreground/78 hover:bg-foreground/[0.1] hover:text-foreground"
            >
              Ver no grafo
            </button>
          )}

          <GlassDropdownMenu>
            <GlassButtonGroup size="sm" material="clear" aria-label="Ações da nota">
              <GlassDropdownMenuTrigger asChild>
                <GlassButtonGroupItem aria-label="Ações da nota">
                  <HugeiconsIcon icon={MoreHorizontalIcon} />
                </GlassButtonGroupItem>
              </GlassDropdownMenuTrigger>
            </GlassButtonGroup>
            <GlassDropdownMenuContent align="end">
              <GlassDropdownMenuItem onSelect={startEditing}>
                <HugeiconsIcon icon={Edit02Icon} />
                <span>Editar nota</span>
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={handleReprocess}>
                <HugeiconsIcon icon={RefreshIcon} />
                <span>Reprocessar análise</span>
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => void handleCopyContent()}>
                <HugeiconsIcon icon={Copy01Icon} />
                <span>Copiar conteúdo</span>
              </GlassDropdownMenuItem>
              <GlassDropdownMenuSeparator />
              <GlassDropdownMenuItem destructive onSelect={() => onRequestDeleteNote(detail)}>
                <HugeiconsIcon icon={Delete02Icon} />
                <span>Excluir nota</span>
              </GlassDropdownMenuItem>
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel"
              className="press inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-foreground/55 hover:bg-foreground/[0.07] hover:text-foreground"
            >
              <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
            </button>
          )}
        </div>
      </div>

      {/* Aviso discreto apenas se houve erro de extração/análise */}
      {detail.error_message && (
        <div className="flex flex-col gap-2 border-l-2 border-amber-500/50 pl-3">
          <p className="text-caption text-amber-600/90 dark:text-amber-300/85">
            {detail.error_message}
          </p>
          <div>
            <button
              type="button"
              onClick={handleReprocess}
              className="press inline-flex items-center gap-1.5 rounded-full border border-foreground/12 bg-foreground/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-foreground/85 hover:bg-foreground/[0.11]"
            >
              <HugeiconsIcon icon={RefreshIcon} className="size-3" />
              <span>Reprocessar</span>
            </button>
          </div>
        </div>
      )}

      {isEditing ? (
        <div className="flex min-w-0 flex-col gap-3">
          <Field name="edit_title" className="flex min-w-0 w-full flex-col gap-1.5">
            <FieldLabel className="text-body-sm font-medium text-foreground">Título</FieldLabel>
            <GlassInput
              size="md"
              material="tinted"
              className="!w-full max-w-full bg-muted"
              value={editTitle}
              onValueChange={setEditTitle}
              clearLabel="Limpar título"
              maxLength={160}
            />
          </Field>
          <NoteComposerArea
            id="edit-note-content"
            label="Conteúdo"
            value={editContent}
            onChange={setEditContent}
            sourceType={detail.source_type}
            rows={8}
            required
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-muted !px-4 text-foreground"
              onClick={() => setIsEditing(false)}
            >
              Cancelar
            </GlassButton>
            <GlassButton
              size="md"
              material="tinted"
              className="bg-brand !px-4 text-white"
              onClick={() => void saveEdit()}
            >
              Salvar
            </GlassButton>
          </div>
        </div>
      ) : (
        <>
          {/* Título respirando livre */}
          <h3 className="break-words font-display text-[21px] leading-snug tracking-[-0.015em] text-foreground">
            {detail.title}
          </h3>

          {/* Link externo (só quando for nota de link) */}
          {isSafeExternalUrl(detail.source_url) && (
            <a
              href={detail.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="press inline-flex max-w-full items-center gap-1.5 text-[12px] text-foreground/55 hover:text-foreground/85"
            >
              <HugeiconsIcon icon={LinkSquare02Icon} className="size-3.5 shrink-0" />
              <span className="truncate font-mono">{detail.source_url}</span>
            </a>
          )}

          {/* Conteúdo editorial direto na superfície (sem caixa ao redor para texto) */}
          {detail.source_type === 'code' ? (
            <pre className="max-w-full overflow-x-auto rounded-xl border border-foreground/[0.08] bg-foreground/[0.04] p-3 font-mono text-[12.5px] leading-relaxed text-foreground/90">
              {detail.content}
            </pre>
          ) : (
            <div className="max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[14.5px] leading-[1.68] text-foreground/88">
              {detail.content}
            </div>
          )}

          {/* Síntese em estilo citação — apenas para notas longas, sem caixa fechada */}
          {showSynthesis && detail.summary && (
            <div className="border-l border-foreground/18 pl-3.5">
              <span className="block text-[11px] font-medium tracking-wide text-foreground/42">
                Síntese
              </span>
              <p className="mt-1 break-words text-[13px] leading-relaxed text-foreground/68">
                {detail.summary}
              </p>
            </div>
          )}

          {/* Tags sem borda em baixa opacidade */}
          {detail.concepts.length > 0 && (
            <p className="flex flex-wrap gap-x-2.5 gap-y-1 font-mono text-[11.5px] text-foreground/38">
              {detail.concepts.map((concept) => (
                <span key={concept}>#{concept}</span>
              ))}
            </p>
          )}

          {/* Histórico de decisão quando a nota venceu uma contradição */}
          {detail.decisions && detail.decisions.length > 0 && (
            <div className="space-y-2 border-t border-foreground/[0.06] pt-4">
              <span className="block text-[11px] font-medium tracking-wide text-foreground/42">
                Decisão registrada
              </span>
              <div className="space-y-2.5">
                {detail.decisions.map((decision, idx) => (
                  <div
                    key={`${decision.discarded_note_id}-${idx}`}
                    className="border-l border-amber-500/40 pl-3"
                  >
                    <p className="text-[12.5px] text-foreground/82">
                      Escolhida no lugar de{' '}
                      <span className="font-medium text-foreground">
                        “{decision.discarded_title}”
                      </span>
                    </p>
                    <p className="mt-0.5 break-words text-[12px] leading-relaxed text-foreground/52">
                      {decision.justification}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Conexões: lista limpa com divisórias 1px (6%), monocromática (+ 1 cor suave só em conflito) */}
          <div className="min-w-0 border-t border-foreground/[0.06] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium tracking-wide text-foreground/42">
                Conexões ({detail.connections.length})
              </span>
              {detail.open_contradictions_count > 0 && (
                <button
                  type="button"
                  onClick={onOpenConflicts}
                  className="press text-[11.5px] text-amber-600/90 hover:text-amber-500 dark:text-amber-400/85"
                >
                  {detail.open_contradictions_count}{' '}
                  {detail.open_contradictions_count === 1 ? 'conflito' : 'conflitos'}
                </button>
              )}
            </div>

            {detail.connections.length === 0 ? (
              <p className="text-[13px] text-foreground/42">
                Nenhuma conexão ligada a esta nota ainda.
              </p>
            ) : (
              <ul className="divide-y divide-foreground/[0.06]">
                {detail.connections.map((conn) => {
                  const meta = CONNECTION_META[conn.type]
                  const isConflict =
                    conn.type === 'contradiction' && conn.status === 'active'
                  const confidenceTooltip = `${Math.round(conn.confidence * 100)}% de confiança${
                    conn.origin === 'user' ? ' · confirmada por você' : ''
                  }`

                  return (
                    <li
                      key={conn.id}
                      title={confidenceTooltip}
                      className="group min-w-0 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 text-[11.5px]',
                            isConflict
                              ? 'font-medium text-amber-600/95 dark:text-amber-400/90'
                              : 'text-foreground/48',
                          )}
                        >
                          {isConflict ? (
                            <span
                              aria-hidden
                              className="size-1.5 rounded-full bg-amber-500 dark:bg-amber-400"
                            />
                          ) : (
                            <span aria-hidden className="text-[11px] opacity-75">
                              {meta.symbol}
                            </span>
                          )}
                          <span>{meta.label}</span>
                        </span>

                        <div className="flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
                          {!isConflict && conn.origin !== 'user' && (
                            <button
                              type="button"
                              title="Confirmar conexão"
                              aria-label="Confirmar conexão"
                              onClick={() =>
                                updateConnMutation.mutate(
                                  { connectionId: conn.id, payload: { confirm: true } },
                                  { onSuccess: () => toast.success('Conexão confirmada') },
                                )
                              }
                              className="press inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-foreground/55 hover:bg-foreground/[0.08] hover:text-foreground"
                            >
                              <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Remover conexão"
                            aria-label="Remover conexão"
                            onClick={() =>
                              deleteConnMutation.mutate(conn.id, {
                                onSuccess: () =>
                                  toast.info('Conexão removida', {
                                    description: 'Este par não será recriado automaticamente.',
                                  }),
                              })
                            }
                            className="press inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-foreground/45 hover:bg-foreground/[0.08] hover:text-amber-500"
                          >
                            <HugeiconsIcon icon={Delete02Icon} className="size-3.5" />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigateToNote(conn.peer_note_id)}
                        className="press mt-1 block max-w-full cursor-pointer break-words text-left text-[13.5px] font-medium text-foreground/92 hover:text-foreground"
                      >
                        {conn.peer_note_title}
                      </button>

                      <p className="mt-0.5 break-words text-[12.5px] leading-relaxed text-foreground/55">
                        {conn.justification}
                      </p>

                      {isConflict && (
                        <div className="mt-2.5">
                          <button
                            type="button"
                            onClick={onOpenConflicts}
                            className="press inline-flex cursor-pointer items-center rounded-full border border-foreground/12 bg-foreground/[0.06] px-3 py-1 text-[12px] font-medium text-foreground/88 backdrop-blur-md hover:bg-foreground/[0.12] hover:text-foreground"
                          >
                            Resolver conflito
                          </button>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}
