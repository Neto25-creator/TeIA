import { onIdTokenChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { useCallback, useEffect, useRef, useState } from 'react'

import { setAuthTokenProvider } from '@/api/client'
import {
  createGoogleAuthProvider,
  getFirebaseAuth,
  isFirebaseConfigured,
} from '@/lib/firebase'

export interface GoogleUserPreview {
  uid: string
  name: string
  email: string
  photoURL?: string | null
}

function mapFirebaseUser(fbUser: User): GoogleUserPreview {
  return {
    uid: fbUser.uid,
    name: fbUser.displayName?.trim() || 'Conta Google',
    email: fbUser.email?.trim() || '',
    photoURL: fbUser.photoURL ?? null,
  }
}

function mapFirebaseErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
      ? err.code
      : ''

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Login cancelado antes de concluir.'
    case 'auth/popup-blocked':
      return 'O navegador bloqueou o popup do Google. Permita popups para este site e tente novamente.'
    case 'auth/unauthorized-domain':
      return 'Este domínio ainda não está autorizado no Firebase Authentication.'
    case 'auth/operation-not-allowed':
      return 'O provedor Google precisa estar ativado no Firebase Authentication.'
    case 'auth/network-request-failed':
      return 'Falha de conexão com o Google. Verifique sua internet e tente novamente.'
    default:
      return err instanceof Error ? err.message : 'Não foi possível entrar com sua conta Google.'
  }
}

export interface UseGoogleAuthOptions {
  onAuthChange?: (user: GoogleUserPreview | null) => void
}

/**
 * Autenticação real com Conta Google via Firebase Auth.
 * Registra o ID Token automaticamente no apiClient (Authorization: Bearer).
 */
export function useGoogleAuth(options: UseGoogleAuthOptions = {}) {
  const [user, setUser] = useState<GoogleUserPreview | null>(null)
  const [authLoading, setAuthLoading] = useState<boolean>(() => isFirebaseConfigured)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  const onAuthChangeRef = useRef(options.onAuthChange)
  onAuthChangeRef.current = options.onAuthChange
  const lastUidRef = useRef<string | null>(null)
  const hydratedRef = useRef(false)

  useEffect(() => {
    const auth = getFirebaseAuth()
    if (!auth) {
      setAuthTokenProvider(null)
      setAuthLoading(false)
      return
    }

    const unsubscribe = onIdTokenChanged(auth, (fbUser) => {
      if (fbUser) {
        setAuthTokenProvider(() => fbUser.getIdToken())
        const mapped = mapFirebaseUser(fbUser)
        setUser(mapped)
        const changed = lastUidRef.current !== mapped.uid
        lastUidRef.current = mapped.uid
        if (hydratedRef.current && changed) {
          onAuthChangeRef.current?.(mapped)
        } else if (!hydratedRef.current) {
          // Primeira hidratação com sessão ativa: recarrega dados autenticados
          onAuthChangeRef.current?.(mapped)
        }
      } else {
        setAuthTokenProvider(null)
        setUser(null)
        const changed = lastUidRef.current !== null
        lastUidRef.current = null
        if (hydratedRef.current && changed) {
          onAuthChangeRef.current?.(null)
        }
      }
      hydratedRef.current = true
      setAuthLoading(false)
    })

    return () => {
      unsubscribe()
    }
  }, [])

  const signInWithGoogle = useCallback(async (): Promise<GoogleUserPreview | null> => {
    const auth = getFirebaseAuth()
    if (!auth) {
      setAuthError(
        'Firebase Auth ainda não está configurado neste ambiente (frontend/.env.local).',
      )
      return null
    }

    setIsSigningIn(true)
    setAuthError(null)
    try {
      const credential = await signInWithPopup(auth, createGoogleAuthProvider())
      const fbUser = credential.user
      setAuthTokenProvider(() => fbUser.getIdToken())
      const mapped = mapFirebaseUser(fbUser)
      setUser(mapped)
      lastUidRef.current = mapped.uid
      onAuthChangeRef.current?.(mapped)
      return mapped
    } catch (err) {
      setAuthError(mapFirebaseErrorMessage(err))
      return null
    } finally {
      setIsSigningIn(false)
    }
  }, [])

  const signOutGoogle = useCallback(async (): Promise<void> => {
    const auth = getFirebaseAuth()
    setAuthError(null)
    setAuthTokenProvider(null)
    setUser(null)
    lastUidRef.current = null
    if (auth) {
      await signOut(auth)
    }
    onAuthChangeRef.current?.(null)
  }, [])

  const clearAuthError = useCallback(() => setAuthError(null), [])

  return {
    googleUser: user,
    isAuthenticated: Boolean(user),
    isFirebaseConfigured,
    authLoading,
    isSigningIn,
    authError,
    clearAuthError,
    signInWithGoogle,
    signOutGoogle,
  }
}
