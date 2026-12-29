import { useEffect, useState } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { HugeiconsIcon } from '@hugeicons/react'
import { Alert02Icon, SparklesIcon } from '@hugeicons/core-free-icons'

import { ApiError, apiClient } from '@/api/client'
import { GlassButton } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import type { QueryResponse } from '@/types/api'

export interface RagAnswerViewProps {
  initialQuestion: string
  onCitedNotesChange: (noteIds: string[]) => void
  onSelectNote: (noteId: string) => void
  onOpenConflicts: () => void
}

/**
 * Painel de Síntese RAG fiel à memória do usuário (F15, Plano 05 Seção 4B).
 * Destaca automaticamente as notas citadas no grafo ao vivo.
 */
const SUGGESTED_QUESTIONS = [
  'O que eu já anotei sobre ORM?',
  'Quais decisões tomei sobre filas e Redis?',
  'Como proteger o extrator de links contra SSRF?',
]

export function RagAnswerView({
  initialQuestion,
  onCitedNotesChange,
  onSelectNote,
  onOpenConflicts,
}: RagAnswerViewProps) {
  const [questionInput, setQuestionInput] = useState(initialQuestion)
  const [activeQuestion, setActiveQuestion] = useState(initialQuestion)
  const [result, setResult] = useState<QueryResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setQuestionInput(initialQuestion)
    setActiveQuestion(initialQuestion)
  }, [initialQuestion])

  useEffect(() => {
    const trimmed = activeQuestion.trim()
    if (trimmed.length < 2) return

    const controller = new AbortController()
    setLoading(true)
    setError(null)

    apiClient
      .queryMemory(trimmed, controller.signal)
      .then((res) => {
        setResult(res)
        onCitedNotesChange(res.cited_notes.map((n) => n.id))
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        const message =
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
              ? err.message
              : 'Não foi possível consultar a memória.'
        setError(message)
        onCitedNotesChange([])
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    return () => {
      controller.abort()
    }
  }, [activeQuestion, onCitedNotesChange])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (questionInput.trim().length >= 2) {
      setActiveQuestion(questionInput.trim())
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-2.5">
        <Field name="rag_question" className="flex min-w-0 w-full flex-col gap-1.5">
          <FieldLabel className="text-body-sm font-medium text-foreground">
            Perguntar à própria memória
          </FieldLabel>
          <GlassInput
            size="md"
            material="tinted"
            className="!w-full max-w-full bg-muted"
            placeholder="Ex.: O que eu já anotei sobre ORM?"
            value={questionInput}
            onValueChange={setQuestionInput}
            clearLabel="Limpar pergunta"
            maxLength={500}
          />
        </Field>
        <div className="flex justify-end">
          <GlassButton
            type="submit"
            size="md"
            material="tinted"
            className="bg-brand text-white"
            disabled={loading || questionInput.trim().length < 2}
            icon={<HugeiconsIcon icon={SparklesIcon} />}
          >
            {loading ? 'Consultando…' : 'Consultar'}
          </GlassButton>
        </div>
      </form>

      {!loading && !result && !error && (
        <div className="space-y-2">
          <span className="font-mono text-micro uppercase text-muted-foreground">
            Sugestões rápidas sobre sua base
          </span>
          <div className="flex flex-col gap-1.5">
            {SUGGESTED_QUESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => {
                  setQuestionInput(suggestion)
                  setActiveQuestion(suggestion)
                }}
                className="press rounded-xl border border-border bg-muted/35 px-3 py-2 text-left text-caption text-foreground hover:border-brand/50"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-border bg-muted/40 p-4 text-body-sm text-muted-foreground">
          Buscando evidências semânticas e conexões na sua base…
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-kind-removed/30 bg-kind-removed/10 p-3 text-caption text-kind-removed"
        >
          {error}
        </div>
      )}

      {!loading && result && (
        <div className="flex min-w-0 flex-col gap-4">
          <div className="min-w-0 rounded-2xl border border-border bg-muted/45 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-micro uppercase text-muted-foreground">
                {result.found_context ? 'Síntese fundamentada' : 'Sem base suficiente'}
              </span>
              <span className="font-mono text-micro text-muted-foreground tabular-nums">
                máx. {Math.round(result.max_similarity * 100)}%
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-body-sm leading-relaxed text-foreground">
              {result.answer}
            </p>
          </div>

          {(result.conflict_alerts.length > 0 || result.related_conflicts.length > 0) && (
            <div className="min-w-0 rounded-2xl border border-kind-removed/35 bg-kind-removed/10 p-3.5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-micro font-medium uppercase text-kind-removed">
                  <HugeiconsIcon icon={Alert02Icon} className="size-3.5 shrink-0" />
                  <span>Contradição aberta relacionada</span>
                </span>
                <button
                  type="button"
                  onClick={onOpenConflicts}
                  className="press font-mono text-micro text-kind-removed underline"
                >
                  Resolver
                </button>
              </div>
              <ul className="space-y-1.5 break-words text-caption text-foreground">
                {result.conflict_alerts.map((alert, idx) => (
                  <li key={idx}>{alert}</li>
                ))}
              </ul>
            </div>
          )}

          {result.cited_notes.length > 0 && (
            <div className="min-w-0 space-y-2">
              <span className="font-mono text-micro uppercase text-muted-foreground">
                Fontes citadas ({result.cited_notes.length}) — clique para focar
              </span>
              <ul className="space-y-2">
                {result.cited_notes.map((cited) => (
                  <li key={cited.id} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectNote(cited.id)}
                      className="press flex w-full min-w-0 flex-col gap-1 rounded-xl border border-border bg-muted/35 p-3 text-left hover:border-brand/50"
                    >
                      <div className="flex w-full min-w-0 items-start justify-between gap-2">
                        <span className="min-w-0 break-words text-body-sm font-medium text-foreground">
                          {cited.title}
                        </span>
                        <span className="shrink-0 font-mono text-micro text-muted-foreground tabular-nums">
                          {cited.is_graph_neighbor
                            ? 'vizinha'
                            : `${Math.round(cited.similarity * 100)}%`}
                        </span>
                      </div>
                      {cited.summary && (
                        <p className="line-clamp-2 break-words text-caption text-muted-foreground">
                          {cited.summary}
                        </p>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
