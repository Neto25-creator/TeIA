import { createContext, useContext } from 'react'

import type { AppTheme } from '@/hooks/useTheme'
import type { NoteRead } from '@/types/api'

export interface MindMapHighlightState {
  theme: AppTheme
  hasFocus: boolean
  focusNodeIds: Set<string>
  selectedNoteId: string | null
  selectedEdgeId: string | null
  hoveredEdgeId: string | null
  openCardMenuId: string | null
  highlightedNoteIds: Set<string>
  conflictedNodeIds: Set<string>
  showSummary: boolean
  onToggleCardMenu: (noteId: string | null) => void
  onEditNote: (noteId: string) => void
  onDeleteNote: (note: NoteRead) => void
}

const noop = () => {}

const DEFAULT_MINDMAP_HIGHLIGHT: MindMapHighlightState = {
  theme: 'dark',
  hasFocus: false,
  focusNodeIds: new Set(),
  selectedNoteId: null,
  selectedEdgeId: null,
  hoveredEdgeId: null,
  openCardMenuId: null,
  highlightedNoteIds: new Set(),
  conflictedNodeIds: new Set(),
  showSummary: true,
  onToggleCardMenu: noop,
  onEditNote: noop,
  onDeleteNote: noop,
}

/**
 * Estado visual transitório (hover, seleção, menu rápido do card, citações RAG e conflitos)
 * separado dos arrays `nodes`/`edges` do React Flow para manter 0 piscadas.
 */
export const MindMapHighlightContext = createContext<MindMapHighlightState>(
  DEFAULT_MINDMAP_HIGHLIGHT,
)

export function useMindMapHighlight(): MindMapHighlightState {
  return useContext(MindMapHighlightContext)
}
