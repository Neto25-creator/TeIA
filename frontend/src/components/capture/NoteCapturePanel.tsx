import { useState } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'

import { ApiError } from '@/api/client'
import { NoteComposerArea } from '@/components/capture/NoteComposerArea'
import {
  GlassActionButton,
  GlassTabs,
  type GlassTabOption,
} from '@/components/liquid-glass'
import { GlassInput, GlassInputError } from '@/components/liquid-glass/glass-input'
import { GlassSelect, type GlassSelectOption } from '@/components/liquid-glass/glass-select'
import { toast } from '@/components/liquid-glass/glass-toast'
import { useCreateNoteMutation } from '@/hooks/useGraphData'
import type { NoteRead, SourceType } from '@/types/api'

const SOURCE_OPTIONS: readonly GlassTabOption<SourceType>[] = [
  { value: 'text', label: 'Texto' },
  { value: 'code', label: 'Código' },
  { value: 'link', label: 'Link' },
]

const LANGUAGE_OPTIONS: GlassSelectOption[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'sql', label: 'SQL' },
  { value: 'bash', label: 'Bash / Shell' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
]

function normalizeUserUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return trimmed
  }
  return `https://${trimmed}`
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(normalizeUserUrl(raw))
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

export interface NoteCapturePanelProps {
  onCreated: (note: NoteRead) => void
  requiresAuth?: boolean
  onRequireAuth?: () => void
}

/**
 * Painel de captura rápida (F01, F02, F03).
 * Contém o ÚNICO GlassActionButton da tela (Plano 05 Seção 2 regra 5).
 */
export function NoteCapturePanel({
  onCreated,
  requiresAuth = false,
  onRequireAuth,
}: NoteCapturePanelProps) {
  const [sourceType, setSourceType] = useState<SourceType>('text')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [codeLanguage, setCodeLanguage] = useState<string>('auto')
  const [urlInvalid, setUrlInvalid] = useState(false)
  const [urlErrorShown, setUrlErrorShown] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const createNoteMutation = useCreateNoteMutation()

  const handleSubmit = async () => {
    setFormError(null)
    setUrlInvalid(false)

    if (requiresAuth) {
      setFormError('Entre com sua conta Google para salvar ideias no seu grafo.')
      onRequireAuth?.()
      throw new Error('Login necessário')
    }

    if (sourceType === 'link') {
      if (!urlInput.trim() || !isValidHttpUrl(urlInput)) {
        setUrlInvalid(true)
        setFormError('Informe uma URL válida (http:// ou https://).')
        throw new Error('URL inválida')
      }
    } else if (!content.trim()) {
      setFormError('Digite ou cole o conteúdo antes de salvar.')
      throw new Error('Conteúdo obrigatório')
    }

    try {
      const created = await createNoteMutation.mutateAsync({
        source_type: sourceType,
        title: title.trim() || null,
        content: content.trim() || null,
        source_url: sourceType === 'link' ? normalizeUserUrl(urlInput) : null,
        code_language:
          sourceType === 'code' && codeLanguage !== 'auto' ? codeLanguage : null,
      })

      setTitle('')
      setContent('')
      setUrlInput('')
      setUrlInvalid(false)

      toast.success('Nota salva na memória', {
        description:
          created.status === 'pending'
            ? 'Análise e conexões em processamento em segundo plano.'
            : created.error_message || 'Registro salvo com sucesso.',
      })

      onCreated(created)
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
            ? err.message
            : 'Falha ao salvar a nota.'
      setFormError(message)
      if (err instanceof ApiError && err.status === 400 && sourceType === 'link') {
        setUrlInvalid(true)
      }
      toast.error('Não foi possível salvar a nota', { description: message })
      throw err
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex items-center justify-between">
        <GlassTabs<SourceType>
          aria-label="Tipo de registro"
          size="md"
          value={sourceType}
          onValueChange={(next) => {
            setSourceType(next)
            setFormError(null)
            setUrlInvalid(false)
            setUrlErrorShown(false)
          }}
          options={SOURCE_OPTIONS}
        />
      </div>

      <Field name="title" className="flex min-w-0 w-full flex-col gap-1.5">
        <FieldLabel className="text-body-sm font-medium text-foreground">
          Título (opcional)
        </FieldLabel>
        <GlassInput
          size="md"
          material="tinted"
          className="!w-full max-w-full bg-muted"
          placeholder="Opcional — a IA sugere se vazio"
          value={title}
          onValueChange={setTitle}
          clearLabel="Limpar título"
          maxLength={160}
        />
      </Field>

      {sourceType === 'link' && (
        <Field name="source_url" invalid={urlInvalid} className="flex min-w-0 w-full flex-col gap-1.5">
          <FieldLabel className="text-body-sm font-medium text-foreground">
            URL do artigo ou documentação
          </FieldLabel>
          <GlassInput
            size="md"
            material="tinted"
            className="!w-full max-w-full bg-muted"
            start="https://"
            placeholder="exemplo.com/artigo"
            value={urlInput}
            onValueChange={(val) => {
              setUrlInput(val)
              if (urlInvalid) setUrlInvalid(false)
            }}
            clearLabel="Limpar URL"
            required
          />
          <GlassInputError
            match
            onShownChange={setUrlErrorShown}
            className="max-w-full !whitespace-normal text-center text-xs leading-4"
          >
            Informe uma URL pública válida.
          </GlassInputError>
        </Field>
      )}

      {sourceType === 'code' && (
        <GlassSelect
          label="Linguagem"
          value={codeLanguage}
          onValueChange={(val) => setCodeLanguage(val || 'auto')}
          options={LANGUAGE_OPTIONS}
          className="!w-full max-w-full"
        />
      )}

      <div className={urlErrorShown && sourceType === 'link' ? 'mt-6 transition-[margin] duration-200' : 'transition-[margin] duration-200'}>
        <NoteComposerArea
          id="note-content-composer"
          label={
            sourceType === 'code'
              ? 'Trecho de código'
              : sourceType === 'link'
                ? 'Notas complementares (opcional)'
                : 'Conteúdo da nota'
          }
          value={content}
          onChange={setContent}
          sourceType={sourceType}
          required={sourceType !== 'link'}
          placeholder={
            sourceType === 'code'
              ? 'Cole seu snippet, função ou decisão técnica…'
              : sourceType === 'link'
                ? 'Anote por que este link é importante ou deixe vazio para extração automática…'
                : 'Registre uma ideia, aprendizado, decisão ou hipótese sem precisar categorizar…'
          }
        />
      </div>

      {formError && (
        <p
          role="alert"
          className="break-words rounded-xl border border-kind-removed/30 bg-kind-removed/10 px-3 py-2 text-caption text-kind-removed"
        >
          {formError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end pr-1 pt-1">
        <GlassActionButton
          size="md"
          material="tinted"
          className="max-w-full bg-brand text-white"
          pendingLabel="Salvando"
          successLabel="Na fila"
          errorLabel="Tentar novamente"
          resetAfter={1800}
          onAction={handleSubmit}
        >
          Salvar e Conectar
        </GlassActionButton>
      </div>
    </div>
  )
}
