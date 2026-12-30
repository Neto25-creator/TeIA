import { useCallback, useMemo, useState } from 'react'

import type { ConnectionRead, ConnectionType, NoteRead, SourceType } from '@/types/api'

export type NodeColorMode = 'theme' | 'source_type'

export interface GraphFiltersState {
  sourceTypes: Record<SourceType, boolean>
  connectionTypes: Record<ConnectionType, boolean>
  colorBy: NodeColorMode
  minConfidence: number
  showLabels: boolean
  onlyContradictions: boolean
  themeFilter: string | null
}

export const INITIAL_GRAPH_FILTERS: GraphFiltersState = {
  sourceTypes: {
    text: true,
    code: true,
    link: true,
  },
  connectionTypes: {
    complement: true,
    thematic: true,
    evolution: true,
    contradiction: true,
  },
  colorBy: 'theme',
  minConfidence: 0.5,
  showLabels: true,
  onlyContradictions: false,
  themeFilter: null,
}

export interface FilteredGraphResult {
  nodes: NoteRead[]
  edges: ConnectionRead[]
  conflictedNodeIds: Set<string>
}

/** Aplica filtros combináveis (F14) de forma pura sobre nós e arestas do grafo. */
export function filterGraphData(
  nodes: NoteRead[],
  edges: ConnectionRead[],
  filters: GraphFiltersState,
): FilteredGraphResult {
  const conflictedNodeIds = new Set<string>()
  for (const edge of edges) {
    if (edge.type === 'contradiction' && edge.status === 'active') {
      conflictedNodeIds.add(edge.source_note_id)
      conflictedNodeIds.add(edge.target_note_id)
    }
  }

  const filteredNodes = nodes.filter((note) => {
    if (!filters.sourceTypes[note.source_type]) return false
    if (filters.themeFilter && (note.primary_theme || 'Sem tema') !== filters.themeFilter) {
      return false
    }
    if (filters.onlyContradictions && !conflictedNodeIds.has(note.id)) {
      return false
    }
    return true
  })

  const visibleNodeIds = new Set(filteredNodes.map((n) => n.id))

  const filteredEdges = edges.filter((edge) => {
    if (!visibleNodeIds.has(edge.source_note_id) || !visibleNodeIds.has(edge.target_note_id)) {
      return false
    }
    if (edge.confidence < filters.minConfidence) return false
    if (filters.onlyContradictions) {
      return edge.type === 'contradiction' && edge.status === 'active'
    }
    return filters.connectionTypes[edge.type]
  })

  return {
    nodes: filteredNodes,
    edges: filteredEdges,
    conflictedNodeIds,
  }
}

export function useGraphFilters(nodes: NoteRead[], edges: ConnectionRead[]) {
  const [filters, setFilters] = useState<GraphFiltersState>(INITIAL_GRAPH_FILTERS)

  const filtered = useMemo(
    () => filterGraphData(nodes, edges, filters),
    [nodes, edges, filters],
  )

  const toggleSourceType = useCallback((sourceType: SourceType, checked: boolean) => {
    setFilters((prev) => ({
      ...prev,
      sourceTypes: { ...prev.sourceTypes, [sourceType]: checked },
    }))
  }, [])

  const toggleConnectionType = useCallback((connectionType: ConnectionType, checked: boolean) => {
    setFilters((prev) => ({
      ...prev,
      connectionTypes: { ...prev.connectionTypes, [connectionType]: checked },
    }))
  }, [])

  const setColorBy = useCallback((colorBy: NodeColorMode) => {
    setFilters((prev) => ({ ...prev, colorBy }))
  }, [])

  const setMinConfidence = useCallback((minConfidence: number) => {
    setFilters((prev) => ({ ...prev, minConfidence }))
  }, [])

  const setShowLabels = useCallback((showLabels: boolean) => {
    setFilters((prev) => ({ ...prev, showLabels }))
  }, [])

  const setOnlyContradictions = useCallback((onlyContradictions: boolean) => {
    setFilters((prev) => ({ ...prev, onlyContradictions }))
  }, [])

  const setThemeFilter = useCallback((themeFilter: string | null) => {
    setFilters((prev) => ({ ...prev, themeFilter }))
  }, [])

  const resetFilters = useCallback(() => setFilters(INITIAL_GRAPH_FILTERS), [])

  return {
    filters,
    filtered,
    toggleSourceType,
    toggleConnectionType,
    setColorBy,
    setMinConfidence,
    setShowLabels,
    setOnlyContradictions,
    setThemeFilter,
    resetFilters,
  }
}
