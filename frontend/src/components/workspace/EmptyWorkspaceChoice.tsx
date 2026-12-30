import { HugeiconsIcon } from '@hugeicons/react'
import { Add01Icon, Key01Icon, PlayIcon } from '@hugeicons/core-free-icons'

import type { ByokConfig } from '@/api/client'
import { GlassButton } from '@/components/liquid-glass'
import { AI_PROVIDER_OPTIONS, getAiProviderLabel } from '@/components/settings/AiProviderDialog'
import { GoogleBrandIcon } from '@/components/settings/GoogleAuthDialog'
import type { GoogleUserPreview } from '@/hooks/useGoogleAuth'

export interface EmptyWorkspaceChoiceProps {
  googleUser: GoogleUserPreview | null
  byokConfig: ByokConfig | null
  freeNotesLimit: number
  freeNotesRemaining: number
  freeQueriesLimit: number
  loadingDemo: boolean
  onStartOwnGraph: () => void
  onStartDemo: () => void
}

/**
 * Tela inicial limpa sobre o canvas atmosférico quando o grafo está vazio:
 * permite escolher entre construir um grafo próprio (com login Google + API key)
 * ou experimentar no Modo Demo gratuito com limite de inclusões.
 */
export function EmptyWorkspaceChoice({
  googleUser,
  byokConfig,
  freeNotesLimit,
  freeNotesRemaining,
  freeQueriesLimit,
  loadingDemo,
  onStartOwnGraph,
  onStartDemo,
}: EmptyWorkspaceChoiceProps) {
  const ownGraphCta = !googleUser
    ? 'Entrar com Google e começar'
    : !byokConfig
      ? 'Conectar IA e começar'
      : 'Criar primeira nota'

  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto px-6 pt-20 pb-12">
      <div className="flex w-full max-w-[780px] flex-col items-center gap-7">
        <div className="flex flex-col items-center space-y-2.5 text-center">
          <h1 className="font-display text-[56px] leading-none tracking-[-0.03em] text-foreground select-none sm:text-[72px]">
            Trama
          </h1>
          <p className="mx-auto max-w-lg text-body-sm text-foreground/65">
            Escolha se prefere criar seu próprio grafo com sua chave de IA ou explorar o Modo Demo
            gratuito.
          </p>
        </div>

        <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
          {/* Card 1: Grafo próprio do zero com API Key + conta Google */}
          <div
            data-glass-skip=""
            className="glass-island-shell relative flex flex-col justify-between gap-5 overflow-hidden rounded-3xl p-6"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-white/60 via-white/25 to-transparent dark:from-white/45 dark:via-white/15 dark:to-transparent"
            />

            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {AI_PROVIDER_OPTIONS.map((provider) => (
                    <span
                      key={provider.id}
                      title={provider.name}
                      className="inline-flex size-8 items-center justify-center rounded-xl border border-border/80 bg-surface/75"
                    >
                      {provider.icon}
                    </span>
                  ))}
                </div>
                <span className="rounded-full border border-border-strong/70 bg-surface/65 px-2.5 py-0.5 font-mono text-[10.5px] text-foreground/75">
                  Sem limite diário
                </span>
              </div>

              <div className="space-y-1.5">
                <h2 className="font-display text-lg text-foreground">
                  Seu grafo com API Key própria
                </h2>
                <p className="text-body-sm leading-relaxed text-foreground/65">
                  Comece do zero com Gemini, ChatGPT, Claude ou DeepSeek. Entre com sua conta Google
                  para manter suas ideias salvas.
                </p>
              </div>

              {(googleUser || byokConfig) && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5 font-mono text-[11px] text-foreground/70">
                  {googleUser && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/65 px-2.5 py-0.5">
                      <GoogleBrandIcon className="size-3.5" />
                      <span>Conectado</span>
                    </span>
                  )}
                  {byokConfig && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/65 px-2.5 py-0.5">
                      <span className="size-1.5 rounded-full bg-emerald-500" />
                      <span>{getAiProviderLabel(byokConfig.provider)} ativa</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="pt-1">
              <GlassButton
                size="md"
                material="tinted"
                iconPosition="start"
                className="!w-full bg-neutral-900 text-white dark:bg-white/92 dark:text-neutral-950"
                icon={
                  !googleUser ? (
                    <GoogleBrandIcon className="size-4" />
                  ) : !byokConfig ? (
                    <HugeiconsIcon icon={Key01Icon} />
                  ) : (
                    <HugeiconsIcon icon={Add01Icon} />
                  )
                }
                onClick={onStartOwnGraph}
              >
                {ownGraphCta}
              </GlassButton>
            </div>
          </div>

          {/* Card 2: Modo Demo gratuito com limite de inclusões */}
          <div
            data-glass-skip=""
            className="glass-island-shell relative flex flex-col justify-between gap-5 overflow-hidden rounded-3xl p-6"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-white/50 via-white/20 to-transparent dark:from-white/35 dark:via-white/12 dark:to-transparent"
            />

            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex size-8 items-center justify-center rounded-xl border border-border/80 bg-surface/75 text-foreground/80">
                  <HugeiconsIcon icon={PlayIcon} className="size-4" />
                </span>
                <span className="rounded-full border border-border/80 bg-surface/55 px-2.5 py-0.5 font-mono text-[10.5px] text-foreground/65 tabular-nums">
                  {freeNotesRemaining}/{freeNotesLimit} inclusões hoje
                </span>
              </div>

              <div className="space-y-1.5">
                <h2 className="font-display text-lg text-foreground">Modo Demo gratuito</h2>
                <p className="text-body-sm leading-relaxed text-foreground/65">
                  Teste agora sem fazer login nem configurar chave: carrega 15 notas conectadas com
                  2 contradições reais para explorar.
                </p>
              </div>

              <p className="font-mono text-[11px] text-foreground/50">
                Limite gratuito: até {freeNotesLimit} notas e {freeQueriesLimit} consultas por dia.
              </p>
            </div>

            <div className="pt-1">
              <GlassButton
                size="md"
                material="clear"
                disabled={loadingDemo}
                className="!w-full"
                onClick={onStartDemo}
              >
                {loadingDemo ? 'Carregando Demo…' : 'Explorar Modo Demo'}
              </GlassButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
