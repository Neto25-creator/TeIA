import { cn } from '@/lib/utils'
import type { ConnectionType, NoteStatus } from '@/types/api'

const NOTE_STATUS_META: Record<
  NoteStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  pending: {
    label: 'Na fila',
    dotClass: 'bg-kind-fixed',
    textClass: 'text-kind-fixed',
  },
  processing: {
    label: 'Analisando…',
    dotClass: 'bg-kind-fixed motion-safe:animate-pulse',
    textClass: 'text-kind-fixed',
  },
  ready: {
    label: 'Conectada',
    dotClass: 'bg-kind-new',
    textClass: 'text-kind-new',
  },
  short_content: {
    label: 'Conteúdo curto',
    dotClass: 'bg-muted-foreground',
    textClass: 'text-muted-foreground',
  },
  failed: {
    label: 'Aguardando tentativa',
    dotClass: 'bg-kind-removed',
    textClass: 'text-kind-removed',
  },
}

const CONNECTION_TYPE_META: Record<
  ConnectionType,
  { label: string; dotClass: string; textClass: string }
> = {
  complement: {
    label: 'Complemento',
    dotClass: 'bg-kind-new',
    textClass: 'text-kind-new',
  },
  thematic: {
    label: 'Relação temática',
    dotClass: 'bg-kind-improved',
    textClass: 'text-kind-improved',
  },
  evolution: {
    label: 'Evolução',
    dotClass: 'bg-kind-fixed',
    textClass: 'text-kind-fixed',
  },
  contradiction: {
    label: 'Contradição',
    dotClass: 'bg-kind-removed',
    textClass: 'text-kind-removed',
  },
}

export interface StatusIndicatorProps {
  status: NoteStatus
  className?: string
}

/** Indicador plano (não-vidro) para status compostos de notas (Plano 05 Seção 4B). */
export function StatusIndicator({ status, className }: StatusIndicatorProps) {
  const meta = NOTE_STATUS_META[status]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-0.5 font-mono text-micro font-medium tabular-nums',
        meta.textClass,
        className,
      )}
    >
      <span aria-hidden className={cn('size-1.5 rounded-full', meta.dotClass)} />
      <span>{meta.label}</span>
    </span>
  )
}

export interface ConnectionTypeIndicatorProps {
  type: ConnectionType
  className?: string
}

/** Etiqueta plana (não-vidro) para categoria de ligação semântica ou contradição. */
export function ConnectionTypeIndicator({ type, className }: ConnectionTypeIndicatorProps) {
  const meta = CONNECTION_TYPE_META[type]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-0.5 font-mono text-micro font-medium',
        meta.textClass,
        className,
      )}
    >
      <span aria-hidden className={cn('size-1.5 rounded-full', meta.dotClass)} />
      <span>{meta.label}</span>
    </span>
  )
}
