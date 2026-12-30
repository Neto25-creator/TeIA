import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
  type OnNodesChange,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  FilterIcon,
  FocusPointIcon,
  GridViewIcon,
  Maximize01Icon,
  Settings01Icon,
  ZoomInAreaIcon,
  ZoomOutAreaIcon,
} from '@hugeicons/core-free-icons'

import { ConnectionTypeIndicator } from '@/components/common/StatusIndicator'
import { MindMapEdge, type MindMapFlowEdge } from '@/components/graph/MindMapEdge'
import {
  MindMapHighlightContext,
  type MindMapHighlightState,
} from '@/components/graph/MindMapHighlightContext'
import {
  NoteCardNode,
  ThemeIslandNode,
  type NoteCardFlowNode,
  type ThemeIslandFlowNode,
} from '@/components/graph/MindMapNodes'
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  computeThemeIslandLayout,
  getNoteAccentColor,
  ISLAND_HEADER_H,
  pickBestHandles,
  resolveNonOverlappingLayout,
} from '@/components/graph/mindmapLayout'
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
  GlassCounter,
} from '@/components/liquid-glass'
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import {
  GlassMenu,
  GlassMenuCheckboxItem,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuLabel,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuSeparator,
  GlassMenuTrigger,
} from '@/components/liquid-glass/glass-menu'
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from '@/components/liquid-glass/glass-popover'
import { useDesktopControlSize } from '@/hooks/useDesktopControlSize'
import type { GraphFiltersState, NodeColorMode } from '@/hooks/useGraphFilters'
import type { AppTheme } from '@/hooks/useTheme'
import type { ConnectionRead, ConnectionType, NoteRead, SourceType } from '@/types/api'

type AnyFlowNode = ThemeIslandFlowNode | NoteCardFlowNode

const NODE_TYPES: NodeTypes = {
  themeIsland: ThemeIslandNode,
  noteCard: NoteCardNode,
}

const EDGE_TYPES: EdgeTypes = {
  mindmapEdge: MindMapEdge,
}

const FIT_VIEW_PADDING = {
  top: '86px',
  right: '40px',
  bottom: '84px',
  left: '40px',
} as const

const FIT_VIEW_OPTIONS = {
  padding: FIT_VIEW_PADDING,
} as const

export interface KnowledgeGraphCanvasProps {
  nodes: NoteRead[]
  edges: ConnectionRead[]
  conflictedNodeIds: Set<string>
  theme: AppTheme
  selectedNoteId: string | null
  highlightedNoteIds: Set<string>
  selectedEdge: ConnectionRead | null
  filters: GraphFiltersState
  onSelectNote: (noteId: string) => void
  onEditNote: (noteId: string) => void
  onDeleteNote: (note: NoteRead) => void
  onSelectEdge: (edge: ConnectionRead | null) => void
  onConfirmEdge: (connectionId: string) => void
  onDeleteEdge: (connectionId: string) => void
  onOpenConflicts: () => void
  onToggleSourceType: (sourceType: SourceType, checked: boolean) => void
  onToggleConnectionType: (connectionType: ConnectionType, checked: boolean) => void
  onChangeColorBy: (mode: NodeColorMode) => void
  onChangeMinConfidence: (val: number) => void
  onChangeShowLabels: (val: boolean) => void
  onChangeOnlyContradictions: (val: boolean) => void
  onClearThemeFilter: () => void
}

function MindMapCanvasInner({
  nodes,
  edges,
  conflictedNodeIds,
  theme,
  selectedNoteId,
  highlightedNoteIds,
  selectedEdge,
  filters,
  onSelectNote,
  onEditNote,
  onDeleteNote,
  onSelectEdge,
  onConfirmEdge,
  onDeleteEdge,
  onOpenConflicts,
  onToggleSourceType,
  onToggleConnectionType,
  onChangeColorBy,
  onChangeMinConfidence,
  onChangeShowLabels,
  onChangeOnlyContradictions,
  onClearThemeFilter,
}: KnowledgeGraphCanvasProps) {
  const { controlSize } = useDesktopControlSize()
  const reactFlow = useReactFlow<AnyFlowNode, MindMapFlowEdge>()
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null)
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null)
  const hoverClearTimerRef = useRef<number | null>(null)
  // Posições customizadas ao arrastar ilhas inteiras (absolutas) ou cards internos (relativas à ilha)
  const [manualIslandPositions, setManualIslandPositions] = useState<
    Record<string, { x: number; y: number }>
  >({})
  const [manualCardRelPositions, setManualCardRelPositions] = useState<
    Record<string, { x: number; y: number }>
  >({})
  const containerRef = useRef<HTMLDivElement>(null)
  const hasFittedRef = useRef(false)
  const lastContainerSizeRef = useRef<{ width: number; height: number } | null>(null)
  // Preserva dimensões já medidas pelo React Flow para que atualizações reais de nós nunca pisquem
  const measuredRef = useRef<Map<string, { width: number; height: number }>>(new Map())

  useEffect(() => {
    return () => {
      if (hoverClearTimerRef.current !== null) {
        window.clearTimeout(hoverClearTimerRef.current)
      }
    }
  }, [])

  const handleNodeHoverEnter = useCallback((nodeId: string) => {
    if (hoverClearTimerRef.current !== null) {
      window.clearTimeout(hoverClearTimerRef.current)
      hoverClearTimerRef.current = null
    }
    setHoveredNodeId((prev) => (prev === nodeId ? prev : nodeId))
  }, [])

  const handleNodeHoverLeave = useCallback(() => {
    if (hoverClearTimerRef.current !== null) {
      window.clearTimeout(hoverClearTimerRef.current)
    }
    hoverClearTimerRef.current = window.setTimeout(() => {
      hoverClearTimerRef.current = null
      setHoveredNodeId(null)
    }, 60)
  }, [])

  const notesById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])

  const baseLayout = useMemo(
    () => computeThemeIslandLayout(nodes, theme, edges),
    [nodes, theme, edges],
  )

  // Garante que novos cards e novas ilhas nunca nasçam sobrepostos a ilhas ou cards já existentes
  const layout = useMemo(
    () => resolveNonOverlappingLayout(baseLayout, manualIslandPositions, manualCardRelPositions),
    [baseLayout, manualIslandPositions, manualCardRelPositions],
  )

  // Conjunto de foco: nó em hover, selecionado ou citações do RAG + vizinhança de 1 salto
  const focusNodeIds = useMemo(() => {
    const activeIds = new Set<string>()
    if (highlightedNoteIds.size > 0) {
      for (const id of highlightedNoteIds) activeIds.add(id)
    }
    const anchor = hoveredNodeId || selectedNoteId
    if (anchor) {
      activeIds.add(anchor)
      for (const edge of edges) {
        if (edge.source_note_id === anchor) activeIds.add(edge.target_note_id)
        if (edge.target_note_id === anchor) activeIds.add(edge.source_note_id)
      }
    }
    if (selectedEdge) {
      activeIds.add(selectedEdge.source_note_id)
      activeIds.add(selectedEdge.target_note_id)
    }
    return activeIds
  }, [hoveredNodeId, selectedNoteId, highlightedNoteIds, selectedEdge, edges])

  const hasFocus = focusNodeIds.size > 0

  // Fecha menu rápido do card ao apertar Escape ou clicar fora
  useEffect(() => {
    if (!openCardMenuId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCardMenuId(null)
    }
    const onPointer = () => setOpenCardMenuId(null)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [openCardMenuId])

  const highlightState = useMemo<MindMapHighlightState>(
    () => ({
      theme,
      hasFocus,
      focusNodeIds,
      selectedNoteId,
      selectedEdgeId: selectedEdge?.id ?? null,
      hoveredEdgeId,
      openCardMenuId,
      highlightedNoteIds,
      conflictedNodeIds,
      showSummary: filters.showLabels,
      onToggleCardMenu: setOpenCardMenuId,
      onEditNote,
      onDeleteNote,
    }),
    [
      theme,
      hasFocus,
      focusNodeIds,
      selectedNoteId,
      selectedEdge?.id,
      hoveredEdgeId,
      openCardMenuId,
      highlightedNoteIds,
      conflictedNodeIds,
      filters.showLabels,
      onEditNote,
      onDeleteNote,
    ],
  )

  const islandsById = useMemo(
    () => new Map(layout.islands.map((island) => [island.id, island])),
    [layout.islands],
  )

  const flowNodes = useMemo<AnyFlowNode[]>(() => {
    const noteIdsByTheme = new Map<string, string[]>()
    for (const note of nodes) {
      const key = note.primary_theme || 'Sem tema'
      const list = noteIdsByTheme.get(key)
      if (list) list.push(note.id)
      else noteIdsByTheme.set(key, [note.id])
    }

    const islandNodes: ThemeIslandFlowNode[] = layout.islands.map((island) => {
      const measured = measuredRef.current.get(island.id)
      return {
        id: island.id,
        type: 'themeIsland',
        position: { x: island.x, y: island.y },
        style: { width: island.width, height: island.height },
        initialWidth: island.width,
        initialHeight: island.height,
        ...(measured ? { measured } : {}),
        draggable: true,
        selectable: false,
        focusable: false,
        zIndex: 0,
        data: {
          themeName: island.themeName,
          noteCount: island.noteCount,
          noteIds: noteIdsByTheme.get(island.themeName) ?? [],
          accentColor: island.accentColor,
        },
      }
    })

    const cardNodes: NoteCardFlowNode[] = nodes.map((note) => {
      const placement = layout.cards.get(note.id)
      const relPos = placement
        ? { x: placement.relX, y: placement.relY }
        : { x: 20, y: ISLAND_HEADER_H }
      const measured = measuredRef.current.get(note.id)
      const width = placement?.width ?? CARD_WIDTH
      const height = placement?.height ?? CARD_HEIGHT
      const parentIsland = placement ? islandsById.get(placement.islandId) : undefined
      const pad = 16
      const extent: [[number, number], [number, number]] | 'parent' = parentIsland
        ? [
            [pad, ISLAND_HEADER_H - 4],
            [
              Math.max(pad + width, parentIsland.width - pad),
              Math.max(ISLAND_HEADER_H + height, parentIsland.height - pad),
            ],
          ]
        : 'parent'

      return {
        id: note.id,
        type: 'noteCard',
        parentId: placement?.islandId,
        extent,
        position: relPos,
        initialWidth: width,
        initialHeight: height,
        ...(measured ? { measured } : {}),
        draggable: true,
        selectable: true,
        zIndex: 10,
        data: {
          note,
          accentColor: getNoteAccentColor(note, filters.colorBy, theme),
          width,
          degree: placement?.degree ?? 0,
          tier: placement?.tier ?? 'standard',
        },
      }
    })

    return [...islandNodes, ...cardNodes]
  }, [layout.islands, layout.cards, islandsById, nodes, filters.colorBy, theme])

  // Estado local de nós garante arraste 100% nativo a 60–144Hz sem recalcular layout a cada pixel
  const [renderNodes, setRenderNodes, onRenderNodesChange] = useNodesState<AnyFlowNode>(flowNodes)
  useEffect(() => {
    setRenderNodes(flowNodes)
  }, [flowNodes, setRenderNodes])

  const flowEdges = useMemo<MindMapFlowEdge[]>(() => {
    return edges.map((conn) => {
      const srcPlacement = layout.cards.get(conn.source_note_id)
      const tgtPlacement = layout.cards.get(conn.target_note_id)
      const srcPos = srcPlacement ? { x: srcPlacement.x, y: srcPlacement.y } : { x: 0, y: 0 }
      const tgtPos = tgtPlacement ? { x: tgtPlacement.x, y: tgtPlacement.y } : { x: 0, y: 0 }
      const { sourceHandle, targetHandle } = pickBestHandles(srcPos, tgtPos)

      return {
        id: conn.id,
        type: 'mindmapEdge',
        source: conn.source_note_id,
        target: conn.target_note_id,
        sourceHandle,
        targetHandle,
        zIndex: 4,
        data: {
          connection: conn,
        },
      }
    })
  }, [edges, layout.cards])

  // Enquadra todas as ilhas uma única vez na primeira carga de notas
  useEffect(() => {
    if (nodes.length === 0 || hasFittedRef.current) return
    hasFittedRef.current = true
    const raf = window.requestAnimationFrame(() => {
      void reactFlow.fitView({ padding: FIT_VIEW_PADDING, duration: 280 })
    })
    return () => window.cancelAnimationFrame(raf)
  }, [nodes.length, reactFlow])

  // Re-enquadra apenas quando o tamanho real do palco mudar (nunca ao alternar filtros)
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let timer = 0
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect) return
      const width = Math.round(rect.width)
      const height = Math.round(rect.height)
      if (width === 0 || height === 0) return

      const prev = lastContainerSizeRef.current
      lastContainerSizeRef.current = { width, height }
      if (!prev || (prev.width === width && prev.height === height)) return

      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        window.requestAnimationFrame(() => {
          void reactFlow.fitView({ padding: FIT_VIEW_PADDING, duration: 180 })
        })
      }, 140)
    })
    observer.observe(el)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
    }
  }, [reactFlow])

  const handleNodesChange: OnNodesChange<AnyFlowNode> = useCallback(
    (changes) => {
      onRenderNodesChange(changes)

      const dimensionChanges = changes.getByType('dimensions')
      for (const change of dimensionChanges) {
        if (change.dimensions && change.dimensions.width > 0 && change.dimensions.height > 0) {
          measuredRef.current.set(change.id, {
            width: change.dimensions.width,
            height: change.dimensions.height,
          })
        }
      }

      const positionChanges = changes.getByType('position')
      if (positionChanges.length === 0) return

      // Só consolida no layout anti-sobreposição ao concluir o arraste (dragging === false)
      const islandUpdates: Record<string, { x: number; y: number }> = {}
      const cardUpdates: Record<string, { x: number; y: number }> = {}
      for (const change of positionChanges) {
        if (!change.position || change.dragging) continue
        if (change.id.startsWith('island:')) {
          islandUpdates[change.id] = { x: change.position.x, y: change.position.y }
        } else {
          cardUpdates[change.id] = { x: change.position.x, y: change.position.y }
        }
      }
      if (Object.keys(islandUpdates).length > 0) {
        setManualIslandPositions((prev) => ({ ...prev, ...islandUpdates }))
      }
      if (Object.keys(cardUpdates).length > 0) {
        setManualCardRelPositions((prev) => ({ ...prev, ...cardUpdates }))
      }
    },
    [onRenderNodesChange],
  )

  const handleZoomIn = () => {
    void reactFlow.zoomIn({ duration: 220 })
  }

  const handleZoomOut = () => {
    void reactFlow.zoomOut({ duration: 220 })
  }

  const handleFitAll = () => {
    void reactFlow.fitView({ padding: FIT_VIEW_PADDING, duration: 300 })
  }

  const handleReorganize = () => {
    setManualIslandPositions({})
    setManualCardRelPositions({})
    window.requestAnimationFrame(() => {
      void reactFlow.fitView({ padding: FIT_VIEW_PADDING, duration: 320 })
    })
  }

  const handleCenterSelected = () => {
    if (!selectedNoteId) return
    const placement = layout.cards.get(selectedNoteId)
    if (!placement) return
    void reactFlow.setCenter(
      placement.x + placement.width / 2,
      placement.y + placement.height / 2,
      {
        zoom: 1.15,
        duration: 300,
      },
    )
  }

  const selectedSourceNote = selectedEdge ? notesById.get(selectedEdge.source_note_id) : null
  const selectedTargetNote = selectedEdge ? notesById.get(selectedEdge.target_note_id) : null

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      <div className="h-full w-full" data-glass-skip="">
        <MindMapHighlightContext.Provider value={highlightState}>
          <ReactFlow
            nodes={renderNodes}
            edges={flowEdges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={handleNodesChange}
          onNodeClick={(_event, node) => {
            setOpenCardMenuId(null)
            if (node.type === 'noteCard') {
              onSelectEdge(null)
              onSelectNote(node.id)
            }
          }}
          onNodeMouseEnter={(_event, node) => {
            if (node.type === 'noteCard') handleNodeHoverEnter(node.id)
          }}
          onNodeMouseLeave={(_event, node) => {
            if (node.type === 'noteCard') handleNodeHoverLeave()
          }}
          onEdgeClick={(_event, edge) => {
            if (edge.data?.connection) {
              onSelectEdge(edge.data.connection)
            }
          }}
          onEdgeMouseEnter={(_event, edge) => setHoveredEdgeId(edge.id)}
          onEdgeMouseLeave={() => setHoveredEdgeId(null)}
          onPaneClick={() => {
            setOpenCardMenuId(null)
            onSelectEdge(null)
          }}
          minZoom={0.32}
          maxZoom={1.75}
          fitView
          fitViewOptions={FIT_VIEW_OPTIONS}
          proOptions={{ hideAttribution: true }}
          nodesConnectable={false}
          elementsSelectable
            className="!bg-transparent"
          />
        </MindMapHighlightContext.Provider>
      </div>

      {/* Pill discreta quando há filtro de tema ativo (abaixo das ilhas do topo) */}
      {filters.themeFilter && (
        <div className="pointer-events-auto absolute top-18 right-4 z-20">
          <button
            type="button"
            onClick={onClearThemeFilter}
            className="press inline-flex max-w-[260px] items-center gap-1.5 rounded-full border border-border-strong bg-surface/80 px-3 py-1 font-mono text-caption text-foreground shadow-sm backdrop-blur-md"
          >
            <span className="truncate">Tema: {filters.themeFilter}</span>
            <span aria-hidden>×</span>
          </button>
        </div>
      )}

      {/* Card flutuante de Aresta Selecionada — GlassCard sobre o mapa (abaixo do título do topo) */}
      {selectedEdge && (
        <div className="pointer-events-auto absolute top-16 left-4 z-20 w-[min(380px,calc(100%-32px))]">
          <GlassCard className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ConnectionTypeIndicator type={selectedEdge.type} />
                <span className="inline-flex items-center font-mono text-micro text-muted-foreground tabular-nums">
                  <GlassCounter value={Math.round(selectedEdge.confidence * 100)} />%
                </span>
              </div>
              <button
                type="button"
                aria-label="Fechar detalhes da conexão"
                onClick={() => onSelectEdge(null)}
                className="press inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
              </button>
            </div>

            <p className="mt-2.5 break-words text-body-sm font-medium text-foreground">
              {selectedSourceNote?.title ?? selectedEdge.source_note_id}{' '}
              <span className="text-muted-foreground">↔</span>{' '}
              {selectedTargetNote?.title ?? selectedEdge.target_note_id}
            </p>
            <p className="mt-1.5 break-words text-caption text-muted-foreground">
              {selectedEdge.justification}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {selectedEdge.type === 'contradiction' && selectedEdge.status === 'active' ? (
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-brand text-white"
                  onClick={onOpenConflicts}
                >
                  Resolver conflito
                </GlassButton>
              ) : (
                selectedEdge.origin !== 'user' && (
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-brand text-white"
                    icon={<HugeiconsIcon icon={CheckmarkCircle02Icon} />}
                    onClick={() => onConfirmEdge(selectedEdge.id)}
                  >
                    Confirmar
                  </GlassButton>
                )
              )}
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-muted text-foreground"
                icon={<HugeiconsIcon icon={Delete02Icon} />}
                onClick={() => onDeleteEdge(selectedEdge.id)}
              >
                Remover
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      )}

      {/* Dock flutuante inferior esquerdo — material="clear" refratando o mapa, altura nativa (40px notebooks / 48px 1920+) */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-20 flex flex-wrap items-center gap-2 2xl:right-4 2xl:bottom-4 2xl:left-4 [&>*]:pointer-events-auto">
        <GlassButtonGroup size={controlSize} material="clear" aria-label="Controles do mapa">
          <GlassButtonGroupItem aria-label="Aumentar zoom" onClick={handleZoomIn}>
            <HugeiconsIcon icon={ZoomInAreaIcon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Reduzir zoom" onClick={handleZoomOut}>
            <HugeiconsIcon icon={ZoomOutAreaIcon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Enquadrar tudo" onClick={handleFitAll}>
            <HugeiconsIcon icon={Maximize01Icon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label="Organizar ilhas por tema"
            title="Organizar ilhas por tema"
            onClick={handleReorganize}
          >
            <HugeiconsIcon icon={GridViewIcon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem
            aria-label="Centralizar nota selecionada"
            disabled={!selectedNoteId}
            onClick={handleCenterSelected}
          >
            <HugeiconsIcon icon={FocusPointIcon} />
          </GlassButtonGroupItem>
        </GlassButtonGroup>

        {/* Filtros combinados via GlassMenu + GlassButtonGroup (altura nativa alinhada ao grupo) */}
        <GlassMenu>
          <GlassButtonGroup size={controlSize} material="clear" aria-label="Filtros do mapa">
            <GlassMenuTrigger asChild>
              <GlassButtonGroupItem aria-label="Filtros do mapa">
                <HugeiconsIcon icon={FilterIcon} />
                <span>Filtros</span>
              </GlassButtonGroupItem>
            </GlassMenuTrigger>
          </GlassButtonGroup>
          <GlassMenuContent side="top" align="start" className="w-56">
            <GlassMenuGroup>
              <GlassMenuLabel>Tipo de nota</GlassMenuLabel>
              <GlassMenuCheckboxItem
                value="text"
                checked={filters.sourceTypes.text}
                onCheckedChange={(v) => onToggleSourceType('text', Boolean(v))}
              >
                Texto
              </GlassMenuCheckboxItem>
              <GlassMenuCheckboxItem
                value="code"
                checked={filters.sourceTypes.code}
                onCheckedChange={(v) => onToggleSourceType('code', Boolean(v))}
              >
                Código
              </GlassMenuCheckboxItem>
              <GlassMenuCheckboxItem
                value="link"
                checked={filters.sourceTypes.link}
                onCheckedChange={(v) => onToggleSourceType('link', Boolean(v))}
              >
                Link
              </GlassMenuCheckboxItem>
            </GlassMenuGroup>

            <GlassMenuSeparator />

            <GlassMenuGroup>
              <GlassMenuLabel>Tipo de ligação</GlassMenuLabel>
              <GlassMenuCheckboxItem
                value="complement"
                checked={filters.connectionTypes.complement}
                onCheckedChange={(v) => onToggleConnectionType('complement', Boolean(v))}
              >
                Complemento
              </GlassMenuCheckboxItem>
              <GlassMenuCheckboxItem
                value="thematic"
                checked={filters.connectionTypes.thematic}
                onCheckedChange={(v) => onToggleConnectionType('thematic', Boolean(v))}
              >
                Temática
              </GlassMenuCheckboxItem>
              <GlassMenuCheckboxItem
                value="evolution"
                checked={filters.connectionTypes.evolution}
                onCheckedChange={(v) => onToggleConnectionType('evolution', Boolean(v))}
              >
                Evolução
              </GlassMenuCheckboxItem>
              <GlassMenuCheckboxItem
                value="contradiction"
                checked={filters.connectionTypes.contradiction}
                onCheckedChange={(v) => onToggleConnectionType('contradiction', Boolean(v))}
              >
                Contradição
              </GlassMenuCheckboxItem>
            </GlassMenuGroup>

            <GlassMenuSeparator />

            <GlassMenuGroup>
              <GlassMenuLabel>Colorir cards por</GlassMenuLabel>
              <GlassMenuRadioGroup
                value={filters.colorBy}
                onValueChange={(val) => onChangeColorBy(val as NodeColorMode)}
              >
                <GlassMenuRadioItem value="theme">Tema principal</GlassMenuRadioItem>
                <GlassMenuRadioItem value="source_type">Tipo de entrada</GlassMenuRadioItem>
              </GlassMenuRadioGroup>
            </GlassMenuGroup>
          </GlassMenuContent>
        </GlassMenu>

        {/* Ajustes visuais via GlassPopover + RangeSlider + Switch (alinhado ao dock) */}
        <GlassPopover from="bottom">
          <GlassPopoverTrigger
            aria-label="Ajustes visuais do mapa"
            className={controlSize === 'md' ? '!h-10 !px-4 !text-sm' : undefined}
          >
            <HugeiconsIcon icon={Settings01Icon} />
            <span>Visual</span>
          </GlassPopoverTrigger>
          <GlassPopoverContent over="edge" side="top" align="start" className="w-72">
            <GlassPopoverTitle>Visual do mapa</GlassPopoverTitle>
            <div className="mt-3 flex flex-col gap-4">
              <RangeSlider
                label="Confiança mínima (%)"
                min={50}
                max={100}
                step={2}
                size="sm"
                showValue
                value={Math.round(filters.minConfidence * 100)}
                onChange={(val) => onChangeMinConfidence(val / 100)}
                theme={theme}
              />
              <Switch
                label="Mostrar prévia nos cards"
                size="sm"
                checked={filters.showLabels}
                onChange={onChangeShowLabels}
                theme={theme}
              />
              <Switch
                label="Destacar só contradições"
                size="sm"
                checked={filters.onlyContradictions}
                onChange={onChangeOnlyContradictions}
                theme={theme}
              />
            </div>
            <div className="mt-4 flex justify-end">
              <GlassPopoverClose variant="solid">Concluir</GlassPopoverClose>
            </div>
          </GlassPopoverContent>
        </GlassPopover>
      </div>
    </div>
  )
}

export const KnowledgeGraphCanvas = memo(function KnowledgeGraphCanvas(
  props: KnowledgeGraphCanvasProps,
) {
  return (
    <ReactFlowProvider>
      <MindMapCanvasInner {...props} />
    </ReactFlowProvider>
  )
})
