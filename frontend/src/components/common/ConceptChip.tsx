import { cn } from '@/lib/utils'

export interface ConceptChipProps {
  label: string
  onClick?: () => void
  active?: boolean
  className?: string
}

/** Etiqueta plana (não-vidro) em Geist Mono para conceitos extraídos (Plano 05 Seção 4B). */
export function ConceptChip({ label, onClick, active = false, className }: ConceptChipProps) {
  const shared = cn(
    'inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-micro transition-colors',
    active
      ? 'border-brand/50 bg-brand/15 text-foreground'
      : 'border-border bg-muted text-muted-foreground',
    onClick && 'press cursor-pointer hover:border-border-strong hover:text-foreground',
    className,
  )

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={shared}>
        #{label}
      </button>
    )
  }

  return <span className={shared}>#{label}</span>
}
