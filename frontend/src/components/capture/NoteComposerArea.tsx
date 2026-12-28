import { cn } from '@/lib/utils'
import type { SourceType } from '@/types/api'

const MAX_CONTENT_CHARS = 10_000
const MIN_MEANINGFUL_CHARS = 20

export interface NoteComposerAreaProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  sourceType: SourceType
  placeholder?: string
  rows?: number
  required?: boolean
  disabled?: boolean
}

/** Campo multilinha seguindo os tokens de styles.css (--code para código, --surface/--muted para texto). */
export function NoteComposerArea({
  id,
  label,
  value,
  onChange,
  sourceType,
  placeholder,
  rows = 7,
  required = false,
  disabled = false,
}: NoteComposerAreaProps) {
  const trimmedLen = value.trim().length
  const isTooShort = sourceType !== 'link' && trimmedLen > 0 && trimmedLen < MIN_MEANINGFUL_CHARS
  const isNearLimit = value.length > MAX_CONTENT_CHARS * 0.9

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-body-sm font-medium text-foreground">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        maxLength={MAX_CONTENT_CHARS}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        className={cn(
          'w-full resize-y rounded-2xl border border-border-strong p-3.5 text-foreground placeholder:text-muted-foreground outline-none transition-colors',
          'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60',
          sourceType === 'code'
            ? 'bg-code font-mono text-ui leading-relaxed'
            : 'bg-muted/40 font-sans text-body-sm leading-relaxed',
        )}
      />
      <div className="flex items-center justify-between gap-2 text-micro">
        <span className={cn(isTooShort ? 'text-kind-fixed' : 'text-muted-foreground')}>
          {isTooShort
            ? `Menos de ${MIN_MEANINGFUL_CHARS} caracteres: será salva como conteúdo curto (sem conexões profundas).`
            : sourceType === 'link'
              ? 'Opcional: adicione observações próprias junto ao texto extraído da página.'
              : 'O conteúdo original nunca é alterado pela IA.'}
        </span>
        <span
          className={cn(
            'shrink-0 font-mono tabular-nums',
            isNearLimit ? 'text-kind-removed' : 'text-muted-foreground',
          )}
        >
          {value.length}/{MAX_CONTENT_CHARS}
        </span>
      </div>
    </div>
  )
}
