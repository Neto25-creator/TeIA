import { useEffect, useState, type ReactNode } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'

import type { AiProviderId, ByokConfig } from '@/api/client'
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
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { cn } from '@/lib/utils'
import type { UserAiSettingsRead } from '@/types/api'

export interface AiProviderOption {
  id: AiProviderId
  name: string
  vendor: string
  modelHint: string
  placeholder: string
  consoleHint: string
  accent: string
  icon: ReactNode
}

function GeminiBrandIcon() {
  return (
    <svg viewBox="0 0 296 298" className="size-5" fill="none" aria-hidden>
      <mask
        id="mmv-gem-a"
        width="296"
        height="298"
        x="0"
        y="0"
        maskUnits="userSpaceOnUse"
        style={{ maskType: 'alpha' }}
      >
        <path
          fill="#3186FF"
          d="M141.201 4.886c2.282-6.17 11.042-6.071 13.184.148l5.985 17.37a184.004 184.004 0 0 0 111.257 113.049l19.304 6.997c6.143 2.227 6.156 10.91.02 13.155l-19.35 7.082a184.001 184.001 0 0 0-109.495 109.385l-7.573 20.629c-2.241 6.105-10.869 6.121-13.133.025l-7.908-21.296a184 184 0 0 0-109.02-108.658l-19.698-7.239c-6.102-2.243-6.118-10.867-.025-13.132l20.083-7.467A183.998 183.998 0 0 0 133.291 26.28l7.91-21.394Z"
        />
      </mask>
      <g mask="url(#mmv-gem-a)">
        <g filter="url(#mmv-gem-b)">
          <ellipse cx="163" cy="149" fill="#3689FF" rx="196" ry="159" />
        </g>
        <g filter="url(#mmv-gem-c)">
          <ellipse cx="33.5" cy="142.5" fill="#F6C013" rx="68.5" ry="72.5" />
        </g>
        <g filter="url(#mmv-gem-d)">
          <ellipse cx="19.5" cy="148.5" fill="#F6C013" rx="68.5" ry="72.5" />
        </g>
        <g filter="url(#mmv-gem-e)">
          <path fill="#FA4340" d="M194 10.5C172 82.5 65.5 134.333 22.5 135L144-66l50 76.5Z" />
        </g>
        <g filter="url(#mmv-gem-f)">
          <path fill="#FA4340" d="M190.5-12.5C168.5 59.5 62 111.333 19 112L140.5-89l50 76.5Z" />
        </g>
        <g filter="url(#mmv-gem-g)">
          <path fill="#14BB69" d="M194.5 279.5C172.5 207.5 66 155.667 23 155l121.5 201 50-76.5Z" />
        </g>
        <g filter="url(#mmv-gem-h)">
          <path fill="#14BB69" d="M196.5 320.5C174.5 248.5 68 196.667 25 196l121.5 201 50-76.5Z" />
        </g>
      </g>
      <defs>
        <filter id="mmv-gem-b" width="464" height="390" x="-69" y="-46" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="18" />
        </filter>
        <filter id="mmv-gem-c" width="265" height="273" x="-99" y="6" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="32" />
        </filter>
        <filter id="mmv-gem-d" width="265" height="273" x="-113" y="12" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="32" />
        </filter>
        <filter id="mmv-gem-e" width="299.5" height="329" x="-41.5" y="-130" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="32" />
        </filter>
        <filter id="mmv-gem-f" width="299.5" height="329" x="-45" y="-153" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="32" />
        </filter>
        <filter id="mmv-gem-g" width="299.5" height="329" x="-41" y="91" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="32" />
        </filter>
        <filter id="mmv-gem-h" width="299.5" height="329" x="-39" y="132" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="32" />
        </filter>
      </defs>
    </svg>
  )
}

function OpenAiBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 text-foreground" fill="currentColor" fillRule="evenodd" aria-hidden>
      <path d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z" />
    </svg>
  )
}

function ClaudeBrandIcon() {
  return (
    <svg viewBox="0 0 256 257" preserveAspectRatio="xMidYMid" className="size-5" aria-hidden>
      <path
        fill="#D97757"
        d="m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0 82.05 1.426l4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999-.064.065Z"
      />
    </svg>
  )
}

function DeepSeekBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden>
      <path
        fill="#4D6BFE"
        d="M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 0 1-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 0 0-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 0 1-.465.137 9.597 9.597 0 0 0-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 0 0 1.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 0 1 1.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 0 1 .415-.287.302.302 0 0 1 .2.288.306.306 0 0 1-.31.307.303.303 0 0 1-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 0 1-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 0 1 .016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 0 1-.254-.078.253.253 0 0 1-.114-.358c.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z"
      />
    </svg>
  )
}

export const AI_PROVIDER_OPTIONS: readonly AiProviderOption[] = [
  {
    id: 'gemini',
    name: 'Gemini',
    vendor: 'Google',
    modelHint: 'gemini-3.5-flash-lite',
    placeholder: 'AIza…',
    consoleHint: 'aistudio.google.com',
    accent: '#3689FF',
    icon: <GeminiBrandIcon />,
  },
  {
    id: 'openai',
    name: 'ChatGPT',
    vendor: 'OpenAI',
    modelHint: 'gpt-4o-mini',
    placeholder: 'sk-proj-…',
    consoleHint: 'platform.openai.com',
    accent: '#10a37f',
    icon: <OpenAiBrandIcon />,
  },
  {
    id: 'claude',
    name: 'Claude',
    vendor: 'Anthropic',
    modelHint: 'claude-3.5-haiku',
    placeholder: 'sk-ant-…',
    consoleHint: 'console.anthropic.com',
    accent: '#D97757',
    icon: <ClaudeBrandIcon />,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    vendor: 'DeepSeek',
    modelHint: 'deepseek-chat',
    placeholder: 'sk-…',
    consoleHint: 'platform.deepseek.com',
    accent: '#4D6BFE',
    icon: <DeepSeekBrandIcon />,
  },
]

export function getAiProviderLabel(id: AiProviderId): string {
  return AI_PROVIDER_OPTIONS.find((item) => item.id === id)?.name ?? 'IA'
}

export interface AiProviderDialogProps {
  controller: ReturnType<typeof createDialogController<unknown, string>>
  activeConfig: ByokConfig | null
  savedAccountSettings?: UserAiSettingsRead | null
  isSignedIn?: boolean
  isSaving?: boolean
  onSave: (config: ByokConfig) => void | Promise<void>
  onDisconnect: () => void | Promise<void>
}

/**
 * Seletor estilizado multi-IA (BYOK) com ícones de marca para Gemini, ChatGPT, Claude e DeepSeek.
 * Quando o usuário está logado com Google, salva criptografada na conta; sem login, usa sessionStorage.
 */
export function AiProviderDialog({
  controller,
  activeConfig,
  savedAccountSettings = null,
  isSignedIn = false,
  isSaving = false,
  onSave,
  onDisconnect,
}: AiProviderDialogProps) {
  const savedProvider =
    isSignedIn && savedAccountSettings?.configured ? savedAccountSettings.provider : null
  const activeProvider = savedProvider ?? activeConfig?.provider ?? null

  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>(
    activeProvider ?? 'gemini',
  )
  const [apiKeyInput, setApiKeyInput] = useState(
    !isSignedIn && activeConfig ? activeConfig.apiKey : '',
  )
  const [saveError, setSaveError] = useState<string | null>(null)
  // Mantém o campo readOnly até o usuário interagir, impedindo autofill de senhas salvas no navegador
  const [inputUnlocked, setInputUnlocked] = useState(false)

  useEffect(() => {
    if (savedProvider) {
      setSelectedProvider(savedProvider)
      setApiKeyInput('')
    } else if (activeConfig) {
      setSelectedProvider(activeConfig.provider)
      setApiKeyInput(activeConfig.apiKey)
    } else {
      setApiKeyInput('')
    }
  }, [activeConfig, savedProvider])

  const activeOption =
    AI_PROVIDER_OPTIONS.find((opt) => opt.id === selectedProvider) ?? AI_PROVIDER_OPTIONS[0]

  const handleSelectProvider = (nextId: AiProviderId) => {
    setSelectedProvider(nextId)
    setSaveError(null)
    if (!isSignedIn && activeConfig && activeConfig.provider === nextId) {
      setApiKeyInput(activeConfig.apiKey)
    } else {
      setApiKeyInput('')
    }
  }

  const trimmedKey = apiKeyInput.trim()
  const hasSavedKeyForSelected =
    Boolean(isSignedIn && savedAccountSettings?.configured && savedAccountSettings.provider === selectedProvider)
  const hasAnyActiveKey = Boolean(savedProvider || activeConfig)

  const handleSubmit = async () => {
    if (!trimmedKey || isSaving) return
    setSaveError(null)
    try {
      await onSave({ provider: selectedProvider, apiKey: trimmedKey })
      setApiKeyInput('')
      setInputUnlocked(false)
      controller.close()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Não foi possível salvar a chave.')
    }
  }

  const handleDisconnectClick = async () => {
    if (isSaving) return
    setSaveError(null)
    try {
      await onDisconnect()
      setApiKeyInput('')
      setInputUnlocked(false)
      controller.close()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Não foi possível remover a chave.')
    }
  }

  return (
    <GlassDialog
      controller={controller}
      onOpenChange={(open) => {
        if (!open) {
          setInputUnlocked(false)
          setSaveError(null)
          setApiKeyInput(!isSignedIn && activeConfig ? activeConfig.apiKey : '')
        }
      }}
    >
      <GlassDialogContent className="sm:max-w-[440px]">
        <GlassDialogTitle>Conectar provedor de IA</GlassDialogTitle>
        <GlassDialogDescription>
          {isSignedIn
            ? 'Sua chave fica salva com criptografia na sua conta Google — não precisa digitar de novo ao entrar.'
            : 'Escolha qual IA deseja usar nesta sessão. Entre com Google para salvar sua chave na conta.'}
        </GlassDialogDescription>

        {/* Grade 2x2 estilizada com ícones das 4 IAs */}
        <div
          role="radiogroup"
          aria-label="Provedores de IA disponíveis"
          className="my-2 grid grid-cols-2 gap-2"
        >
          {AI_PROVIDER_OPTIONS.map((option) => {
            const isSelected = option.id === selectedProvider
            const isConnected = activeProvider === option.id

            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelectProvider(option.id)}
                className={cn(
                  'press relative flex cursor-pointer items-center gap-2.5 overflow-hidden rounded-2xl border p-3 text-left transition-all duration-150',
                  isSelected
                    ? 'border-foreground/30 bg-foreground/[0.08] shadow-sm'
                    : 'border-border bg-muted/40 hover:border-border-strong hover:bg-muted/70',
                )}
                style={
                  isSelected
                    ? {
                        borderColor: `color-mix(in srgb, ${option.accent} 55%, var(--border-strong))`,
                        boxShadow: `inset 0 1px 0 0 color-mix(in srgb, ${option.accent} 32%, rgba(255,255,255,0.2)), 0 8px 20px -12px color-mix(in srgb, ${option.accent} 55%, transparent)`,
                      }
                    : undefined
                }
              >
                <span
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/80 bg-surface/80"
                  style={{ color: option.accent }}
                >
                  {option.icon}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[13.5px] font-semibold text-foreground">
                      {option.name}
                    </span>
                    {isConnected && (
                      <span
                        title="Conectada nesta sessão"
                        className="size-1.5 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]"
                      />
                    )}
                  </span>
                  <span className="block truncate font-mono text-[10.5px] text-muted-foreground">
                    {option.vendor}
                  </span>
                </span>
              </button>
            )
          })}
        </div>

        {/* Campo da chave do provedor selecionado (anti-autofill: type="text" + máscara CSS + readOnly até foco) */}
        <div className="my-2 min-w-0 space-y-2">
          {hasSavedKeyForSelected && savedAccountSettings?.key_hint && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-[12px]">
              <span className="flex items-center gap-2 text-foreground/85">
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]"
                />
                <span>Salva na sua conta</span>
              </span>
              <span className="font-mono text-[11px] text-foreground/70">
                {savedAccountSettings.key_hint}
              </span>
            </div>
          )}

          <Field name="provider_session_token" className="flex min-w-0 w-full flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <FieldLabel className="text-body-sm font-medium text-foreground">
                {hasSavedKeyForSelected
                  ? `Atualizar chave ${activeOption.name}`
                  : `Chave ${activeOption.name}`}
              </FieldLabel>
              <span className="truncate font-mono text-[10.5px] text-muted-foreground">
                {activeOption.modelHint}
              </span>
            </div>
            <GlassInput
              type="text"
              size="md"
              material="tinted"
              className="!w-full max-w-full bg-muted"
              inputClassName="secret-key-mask"
              placeholder={
                hasSavedKeyForSelected
                  ? 'Cole uma nova chave apenas se quiser substituir'
                  : activeOption.placeholder
              }
              value={apiKeyInput}
              onValueChange={(next) => {
                setApiKeyInput(next)
                if (saveError) setSaveError(null)
              }}
              clearLabel="Limpar chave"
              readOnly={!inputUnlocked}
              onFocus={() => setInputUnlocked(true)}
              onPointerDown={() => setInputUnlocked(true)}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-bwignore="true"
              data-form-type="other"
            />
          </Field>

          {saveError && (
            <p
              role="alert"
              className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-600 dark:text-amber-300"
            >
              {saveError}
            </p>
          )}

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Obtenha sua chave em{' '}
            <span className="font-mono text-foreground/75">{activeOption.consoleHint}</span>.{' '}
            {isSignedIn
              ? 'Guardada com criptografia na sua conta e nunca exibida novamente.'
              : 'Sem login, fica só nesta aba (sessionStorage).'}
          </p>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose disabled={isSaving}>Cancelar</GlassDialogClose>
          {hasAnyActiveKey && (
            <GlassButton
              size="sm"
              material="clear"
              disabled={isSaving}
              className="text-red-500 hover:bg-red-500/10 dark:text-red-400"
              onClick={() => void handleDisconnectClick()}
            >
              {isSignedIn && savedProvider ? 'Remover da conta' : 'Desconectar'}
            </GlassButton>
          )}
          <GlassButton
            size="sm"
            material="tinted"
            disabled={!trimmedKey || isSaving}
            className="bg-neutral-900 text-white dark:bg-white/92 dark:text-neutral-950"
            onClick={() => void handleSubmit()}
          >
            {isSaving
              ? 'Salvando…'
              : hasSavedKeyForSelected
                ? 'Atualizar chave'
                : isSignedIn
                  ? `Salvar ${activeOption.name}`
                  : `Conectar ${activeOption.name}`}
          </GlassButton>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
