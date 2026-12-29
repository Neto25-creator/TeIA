import { useEffect, useState } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  CheckmarkCircle02Icon,
  Copy01Icon,
  Delete02Icon,
  Edit02Icon,
  LinkSquare02Icon,
  MoreHorizontalIcon,
  RefreshIcon,
} from '@hugeicons/core-free-icons'

import { NoteComposerArea } from '@/components/capture/NoteComposerArea'
import { ConceptChip } from '@/components/common/ConceptChip'
import {
  ConnectionTypeIndicator,
  StatusIndicator,
} from '@/components/common/StatusIndicator'
import { GlassButton } from '@/components/liquid-glass'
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
import type { NoteDetail } from '@/types/api'

function isSafeExternalUrl(url: string | null): url is string {
  if (!url) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export interface NoteInspectorPanelProps {
  noteId: string
  onNavigateToNote: (noteId: string) => void
  onSelectTheme: (themeName: string) => void
  onRequestDeleteNote: (note: NoteDetail) => void
  onOpenConflicts: () => void
}

export function NoteInspectorPanel({
  noteId,
  onNavigateToNote,
  onSelectTheme,
  onRequestDeleteNote,
  onOpenConflicts,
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

  if (detailQuery.isPending) {
    return <p className="text-body-sm text-muted-foreground">Carregando detalhes da nota…</p>
  }

  const detail = detailQuery.data
  if (!detail) {
    return <p className="text-body-sm text-muted-foreground">Nota não encontrada.</p>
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

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Linha de status + menu secundário ⋯ (Plano 05 Seção 4A) */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <StatusIndicator status={detail.status} />
          <span className="font-mono text-micro uppercase text-muted-foreground">
            {detail.source_type}
          </span>
          {detail.code_language && (
            <span className="font-mono text-micro text-muted-foreground">
              · {detail.code_language}
            </span>
          )}
        </div>

        <GlassDropdownMenu>
          <GlassDropdownMenuTrigger asChild>
            <GlassButton
              size="sm"
              material="tinted"
              className="w-8 !px-0 bg-muted text-foreground"
              aria-label="Ações da nota"
              icon={<HugeiconsIcon icon={MoreHorizontalIcon} />}
            />
          </GlassDropdownMenuTrigger>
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
      </div>

      {/* Aviso de erro/limite com ação rápida de reprocessar */}
      {detail.error_message && (
        <div className="flex flex-col gap-2 rounded-xl border border-kind-fixed/30 bg-kind-fixed/10 p-3">
          <p className="text-caption text-kind-fixed">{detail.error_message}</p>
          <div className="flex justify-end">
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-muted text-foreground"
              icon={<HugeiconsIcon icon={RefreshIcon} />}
              onClick={handleReprocess}
            >
              Reprocessar
            </GlassButton>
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
            label="Conteúdo original"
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
          <div className="min-w-0 space-y-1.5">
            <h3 className="break-words font-display text-title text-foreground">{detail.title}</h3>
            {detail.primary_theme && (
              <button
                type="button"
                onClick={() => onSelectTheme(detail.primary_theme!)}
                className="press max-w-full truncate font-mono text-caption text-brand hover:underline"
              >
                {detail.primary_theme}
              </button>
            )}
          </div>

          {isSafeExternalUrl(detail.source_url) && (
            <a
              href={detail.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="press flex w-full min-w-0 items-center gap-1.5 rounded-xl border border-border bg-muted/40 px-3 py-2 font-mono text-caption text-brand hover:border-border-strong"
            >
              <HugeiconsIcon icon={LinkSquare02Icon} className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{detail.source_url}</span>
            </a>
          )}

          {detail.summary && (
            <div className="min-w-0 rounded-xl border border-border bg-muted/50 p-3">
              <span className="block font-mono text-micro uppercase text-muted-foreground">
                Resumo da IA
              </span>
              <p className="mt-1 break-words text-body-sm text-foreground">{detail.summary}</p>
            </div>
          )}

          {detail.concepts.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {detail.concepts.map((concept) => (
                <ConceptChip key={concept} label={concept} />
              ))}
            </div>
          )}

          <div className="min-w-0 space-y-1.5">
            <span className="font-mono text-micro uppercase text-muted-foreground">
              Conteúdo original
            </span>
            <pre
              className={
                detail.source_type === 'code'
                  ? 'max-w-full overflow-x-auto rounded-xl border border-border bg-code p-3 font-mono text-ui text-foreground'
                  : 'max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-xl border border-border bg-muted/30 p-3 font-sans text-body-sm text-foreground'
              }
            >
              {detail.content}
            </pre>
          </div>

          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-micro uppercase text-muted-foreground">
                Conexões diretas ({detail.connections.length})
              </span>
              {detail.open_contradictions_count > 0 && (
                <button
                  type="button"
                  onClick={onOpenConflicts}
                  className="press font-mono text-micro text-kind-removed hover:underline"
                >
                  {detail.open_contradictions_count}{' '}
                  {detail.open_contradictions_count === 1 ? 'conflito aberto' : 'conflitos abertos'}
                </button>
              )}
            </div>

            {detail.connections.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">
                Nenhuma conexão ligada a esta nota ainda.
              </p>
            ) : (
              <ul className="space-y-2">
                {detail.connections.map((conn) => (
                  <li
                    key={conn.id}
                    className="min-w-0 rounded-xl border border-border bg-muted/35 p-3"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <ConnectionTypeIndicator type={conn.type} />
                      <span className="font-mono text-micro text-muted-foreground tabular-nums">
                        {Math.round(conn.confidence * 100)}%
                        {conn.origin === 'user' ? ' · confirmada' : ''}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigateToNote(conn.peer_note_id)}
                      className="press block max-w-full break-words text-left text-body-sm font-medium text-foreground hover:text-brand"
                    >
                      {conn.peer_note_title}
                    </button>
                    <p className="mt-1 break-words text-caption text-muted-foreground">
                      {conn.justification}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {conn.type === 'contradiction' && conn.status === 'active' ? (
                        <button
                          type="button"
                          onClick={onOpenConflicts}
                          className="press font-mono text-micro text-kind-removed hover:underline"
                        >
                          Resolver conflito →
                        </button>
                      ) : (
                        conn.origin !== 'user' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateConnMutation.mutate(
                                { connectionId: conn.id, payload: { confirm: true } },
                                { onSuccess: () => toast.success('Conexão confirmada') },
                              )
                            }
                            className="press inline-flex items-center gap-1 font-mono text-micro text-kind-new hover:underline"
                          >
                            <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-3.5" />
                            <span>Confirmar</span>
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          deleteConnMutation.mutate(conn.id, {
                            onSuccess: () =>
                              toast.info('Conexão removida', {
                                description: 'Este par não será recriado automaticamente.',
                              }),
                          })
                        }
                        className="press inline-flex items-center gap-1 font-mono text-micro text-muted-foreground hover:text-kind-removed"
                      >
                        <HugeiconsIcon icon={Delete02Icon} className="size-3.5" />
                        <span>Remover</span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}
