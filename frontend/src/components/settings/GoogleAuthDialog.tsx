import { GlassButton } from '@/components/liquid-glass'
import {
  createDialogController,
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import type { GoogleUserPreview } from '@/hooks/useGoogleAuth'

export function GoogleBrandIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3c-1.08.72-2.45 1.16-4.06 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  )
}

export interface GoogleAuthDialogProps {
  controller: ReturnType<typeof createDialogController<unknown, string>>
  user: GoogleUserPreview | null
  reason?: string | null
  isConfigured?: boolean
  isSigningIn?: boolean
  authError?: string | null
  onSignIn: () => Promise<void> | void
  onSignOut: () => Promise<void> | void
}

/**
 * Diálogo de autenticação com Conta Google (Firebase Auth).
 * Exigido antes de criar/salvar ideias em um grafo próprio fora do Modo Demo.
 */
export function GoogleAuthDialog({
  controller,
  user,
  reason,
  isConfigured = true,
  isSigningIn = false,
  authError,
  onSignIn,
  onSignOut,
}: GoogleAuthDialogProps) {
  return (
    <GlassDialog controller={controller}>
      <GlassDialogContent className="sm:max-w-[410px]">
        <GlassDialogTitle>{user ? 'Conta Google conectada' : 'Entrar com Google'}</GlassDialogTitle>
        <GlassDialogDescription>
          {user
            ? 'Seu grafo pessoal fica salvo na nuvem e isolado exclusivamente na sua conta.'
            : reason ||
              'Entre com sua conta Google para salvar seu grafo, suas notas e conexões fora do Modo Demo.'}
        </GlassDialogDescription>

        {user ? (
          <div className="my-2 flex items-center gap-3 rounded-2xl border border-border bg-muted/45 p-3.5">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="size-10 shrink-0 rounded-full border border-border-strong object-cover"
              />
            ) : (
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface">
                <GoogleBrandIcon className="size-5" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-body-sm font-semibold text-foreground">{user.name}</p>
              <p className="truncate font-mono text-caption text-muted-foreground">{user.email}</p>
            </div>
            <span className="size-2 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.75)]" />
          </div>
        ) : (
          <div className="my-2 space-y-2.5">
            <GlassButton
              disabled={isSigningIn || !isConfigured}
              onClick={() => void onSignIn()}
              className="!w-full !justify-center"
            >
              <GoogleBrandIcon className="size-4" />
              <span>{isSigningIn ? 'Conectando com Google…' : 'Continuar com Google'}</span>
            </GlassButton>
            {authError && (
              <p
                role="alert"
                className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-caption text-red-400"
              >
                {authError}
              </p>
            )}
            {!isConfigured && !authError && (
              <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-caption text-amber-300">
                Configure as variáveis VITE_FIREBASE_* em frontend/.env.local para ativar o login
                Google.
              </p>
            )}
            <p className="text-center text-[11px] text-muted-foreground">
              Autenticação oficial Google via Firebase Auth · seus dados ficam privados no Neon
              Postgres.
            </p>
          </div>
        )}

        <GlassDialogFooter>
          <GlassDialogClose>Fechar</GlassDialogClose>
          {user && (
            <GlassDialogClose variant="destructive" onClick={() => void onSignOut()}>
              Sair da conta
            </GlassDialogClose>
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
