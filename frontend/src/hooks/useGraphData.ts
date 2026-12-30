import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { apiClient } from '@/api/client'
import type {
  ConnectionUpdatePayload,
  NoteCreatePayload,
  NoteUpdatePayload,
} from '@/types/api'

export interface ScopedQueryOptions {
  enabled?: boolean
  ownerUid?: string | null
}

export function useHealthQuery(options: ScopedQueryOptions = {}) {
  const { enabled = true, ownerUid = null } = options
  return useQuery({
    queryKey: ['health', ownerUid ?? 'anon'],
    queryFn: ({ signal }) => apiClient.getHealth(signal),
    enabled,
    retry: 2,
    staleTime: 30_000,
  })
}

export function useGraphQuery(includeResolved = false, options: ScopedQueryOptions = {}) {
  const { enabled = true, ownerUid = null } = options
  return useQuery({
    queryKey: ['graph', ownerUid ?? 'anon', { includeResolved }],
    queryFn: ({ signal }) => apiClient.getGraph(includeResolved, signal),
    enabled,
    staleTime: 10_000,
  })
}

export function useNoteDetailQuery(noteId: string | null) {
  return useQuery({
    queryKey: ['note', noteId],
    queryFn: ({ signal }) => apiClient.getNoteDetail(noteId!, signal),
    enabled: Boolean(noteId),
  })
}

export function useCreateNoteMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: NoteCreatePayload) => apiClient.createNote(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['health'] })
    },
  })
}

export function useUpdateNoteMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ noteId, payload }: { noteId: string; payload: NoteUpdatePayload }) =>
      apiClient.updateNote(noteId, payload),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['note', updated.id] })
    },
  })
}

export function useDeleteNoteMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (noteId: string) => apiClient.deleteNote(noteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['health'] })
    },
  })
}

export function useReprocessNoteMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (noteId: string) => apiClient.reprocessNote(noteId),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['note', updated.id] })
    },
  })
}

export function useUpdateConnectionMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      connectionId,
      payload,
    }: {
      connectionId: string
      payload: ConnectionUpdatePayload
    }) => apiClient.updateConnection(connectionId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['note'] })
      void queryClient.invalidateQueries({ queryKey: ['health'] })
    },
  })
}

export function useDeleteConnectionMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (connectionId: string) => apiClient.deleteConnection(connectionId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['note'] })
      void queryClient.invalidateQueries({ queryKey: ['health'] })
    },
  })
}

export function useResetDemoMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => apiClient.resetDemo(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['note'] })
      void queryClient.invalidateQueries({ queryKey: ['health'] })
    },
  })
}

export function useClearWorkspaceMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => apiClient.clearWorkspace(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['graph'] })
      void queryClient.invalidateQueries({ queryKey: ['note'] })
      void queryClient.invalidateQueries({ queryKey: ['health'] })
    },
  })
}
