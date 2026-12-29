import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from 'react-force-graph-2d'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  FilterIcon,
  FocusPointIcon,
  Maximize01Icon,
  Settings01Icon,
  ZoomInAreaIcon,
  ZoomOutAreaIcon,
} from '@hugeicons/core-free-icons'

import { ConnectionTypeIndicator } from '@/components/common/StatusIndicator'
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
import type { GraphFiltersState, NodeColorMode } from '@/hooks/useGraphFilters'
import type { AppTheme } from '@/hooks/useTheme'
import type { ConnectionRead, ConnectionType, NoteRead, SourceType } from '@/types/api'

interface GraphNodeDatum extends NodeObject {
  id: string
  note: NoteRead
}

interface GraphLinkDatum extends LinkObject {
  id: string
  source: string | GraphNodeDatum
  target: string | GraphNodeDatum
  connection: ConnectionRead
}

const THEME_PALETTE_DARK = [
  '#5aa8ff',
  '#4fd6a0',
  '#f2c27b',
  '#c69cff',
  '#64d8cb',
  '#ff9f7a',
]

const THEME_PALETTE_LIGHT = [
  '#1b5bcc',
  '#007044',
  '#954f00',
  '#6d3ec9',
  '#0f766e',
  '#c2410c',
]

function hashIndex(text: string, modulo: number): number {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  }
  return hash % modulo
}

function getEndpointId(endpoint: string | number | GraphNodeDatum | undefined): string {
  if (typeof endpoint === 'string') return endpoint
  if (typeof endpoint === 'number') return String(endpoint)
  return endpoint?.id ?? ''
}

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

export function KnowledgeGraphCanvas({
  nodes,
  edges,
  conflictedNodeIds,
  theme,
  selectedNoteId,
  highlightedNoteIds,
  selectedEdge,
  filters,
  onSelectNote,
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
  const containerRef = useRef<HTMLDivElement>(null)
  const fgRef = useRef<ForceGraphMethods<GraphNodeDatum, GraphLinkDatum> | undefined>(undefined)
  const [size, setSize] = useState({ width: 800, height: 520 })
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [pulsePhase, setPulsePhase] = useState(0)

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }, [])

  // Redimensiona o Canvas 2D conforme o container do palco
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) })
      }
    }
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Anel pulsante discreto apenas quando há nós em pending/processing e movimento liberado
  const hasProcessingNode = useMemo(
    () => nodes.some((n) => n.status === 'pending' || n.status === 'processing'),
    [nodes],
  )

  useEffect(() => {
    if (!hasProcessingNode || prefersReducedMotion) return
    let rafId = 0
    const tick = (t: number) => {
      setPulsePhase((t / 900) % 1)
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [hasProcessingNode, prefersReducedMotion])

  const notesById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])

  const graphData = useMemo(
    () => ({
      nodes: nodes.map((note) => ({ id: note.id, note })),
      links: edges.map((connection) => ({
        id: connection.id,
        source: connection.source_note_id,
        target: connection.target_note_id,
        connection,
      })),
    }),
    [nodes, edges],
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

  const colors = useMemo(() => {
    const dark = theme === 'dark'
    return {
      brand: '#3291ff',
      complement: dark ? '#4fd6a0' : '#007044',
      thematic: dark ? '#7cb0ff' : '#1b5bcc',
      evolution: dark ? '#f2c27b' : '#954f00',
      contradiction: dark ? '#f58aa6' : '#b4234a',
      label: dark ? '#f4f4f5' : '#0b0b0c',
      labelBg: dark ? 'rgba(13, 14, 16, 0.82)' : 'rgba(255, 255, 255, 0.86)',
      palette: dark ? THEME_PALETTE_DARK : THEME_PALETTE_LIGHT,
    }
  }, [theme])

  const getNodeColor = useCallback(
    (note: NoteRead) => {
      if (filters.colorBy === 'source_type') {
        if (note.source_type === 'code') return colors.evolution
        if (note.source_type === 'link') return colors.thematic
        return colors.complement
      }
      const key = note.primary_theme || 'Sem tema'
      return colors.palette[hashIndex(key, colors.palette.length)]
    },
    [filters.colorBy, colors],
  )

  const getEdgeColor = useCallback(
    (type: ConnectionType) => {
      if (type === 'complement') return colors.complement
      if (type === 'thematic') return colors.thematic
      if (type === 'evolution') return colors.evolution
      return colors.contradiction
    },
    [colors],
  )

  const handleZoomIn = () => {
    const fg = fgRef.current
    if (!fg) return
    const current = fg.zoom()
    fg.zoom(current * 1.3, 240)
  }

  const handleZoomOut = () => {
    const fg = fgRef.current
    if (!fg) return
    const current = fg.zoom()
    fg.zoom(Math.max(0.35, current / 1.3), 240)
  }

  const handleFitAll = () => {
    fgRef.current?.zoomToFit(320, 60)
  }

  const handleCenterSelected = () => {
    if (!selectedNoteId || !fgRef.current) return
    const target = graphData.nodes.find((n) => n.id === selectedNoteId) as
      | (GraphNodeDatum & { x?: number; y?: number })
      | undefined
    if (target && typeof target.x === 'number' && typeof target.y === 'number') {
      fgRef.current.centerAt(target.x, target.y, 320)
      fgRef.current.zoom(2.2, 320)
    }
  }

  const drawNode = useCallback(
    (nodeObj: GraphNodeDatum, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const note = nodeObj.note
      const x = nodeObj.x ?? 0
      const y = nodeObj.y ?? 0
      const isSelected = note.id === selectedNoteId
      const isRagCited = highlightedNoteIds.has(note.id)
      const isHovered = note.id === hoveredNodeId
      const isConflicted = conflictedNodeIds.has(note.id)
      const isProcessing = note.status === 'pending' || note.status === 'processing'
      const dimmed = hasFocus && !focusNodeIds.has(note.id)

      const radius = isSelected || isRagCited ? 7.5 : isHovered ? 6.8 : 5.6
      const fill = getNodeColor(note)

      ctx.save()
      ctx.globalAlpha = dimmed ? 0.18 : 1

      // Halo pulsante para notas na fila/analisando
      if (isProcessing && !prefersReducedMotion) {
        const ringRadius = radius + 3 + pulsePhase * 7
        ctx.beginPath()
        ctx.arc(x, y, ringRadius, 0, Math.PI * 2)
        ctx.strokeStyle = colors.evolution
        ctx.lineWidth = 1.4 / globalScale
        ctx.globalAlpha = (1 - pulsePhase) * 0.65
        ctx.stroke()
        ctx.globalAlpha = dimmed ? 0.18 : 1
      }

      // Contorno luminoso quando selecionado ou citado no RAG
      if (isSelected || isRagCited) {
        ctx.beginPath()
        ctx.arc(x, y, radius + 3.2, 0, Math.PI * 2)
        ctx.strokeStyle = colors.brand
        ctx.lineWidth = 2 / globalScale
        ctx.stroke()
      }

      // Contorno carmim para nós com contradição aberta
      if (isConflicted) {
        ctx.beginPath()
        ctx.arc(x, y, radius + 1.8, 0, Math.PI * 2)
        ctx.strokeStyle = colors.contradiction
        ctx.lineWidth = 1.6 / globalScale
        ctx.stroke()
      }

      // Corpo do nó
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fillStyle = fill
      ctx.fill()

      // Rótulo legível conforme zoom, hover, seleção ou toggle
      const shouldDrawLabel =
        isSelected ||
        isHovered ||
        isRagCited ||
        (filters.showLabels && globalScale >= 0.85)

      if (shouldDrawLabel && !dimmed) {
        const label = note.title.length > 32 ? `${note.title.slice(0, 31)}…` : note.title
        const fontSize = Math.max(10, 12 / globalScale)
        ctx.font = `500 ${fontSize}px Geist, ui-sans-serif, system-ui, sans-serif`
        const textWidth = ctx.measureText(label).width
        const padX = 5 / globalScale
        const padY = 2.5 / globalScale
        const boxY = y + radius + 4 / globalScale

        ctx.fillStyle = colors.labelBg
        ctx.beginPath()
        ctx.roundRect(
          x - textWidth / 2 - padX,
          boxY,
          textWidth + padX * 2,
          fontSize + padY * 2,
          4 / globalScale,
        )
        ctx.fill()

        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        ctx.fillStyle = colors.label
        ctx.fillText(label, x, boxY + padY)
      }

      ctx.restore()
    },
    [
      selectedNoteId,
      highlightedNoteIds,
      hoveredNodeId,
      conflictedNodeIds,
      hasFocus,
      focusNodeIds,
      getNodeColor,
      prefersReducedMotion,
      pulsePhase,
      colors,
      filters.showLabels,
    ],
  )

  const drawLink = useCallback(
    (linkObj: GraphLinkDatum, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const conn = linkObj.connection
      const src = linkObj.source as GraphNodeDatum & { x?: number; y?: number }
      const tgt = linkObj.target as GraphNodeDatum & { x?: number; y?: number }
      if (
        typeof src?.x !== 'number' ||
        typeof src?.y !== 'number' ||
        typeof tgt?.x !== 'number' ||
        typeof tgt?.y !== 'number'
      ) {
        return
      }

      const srcId = getEndpointId(linkObj.source)
      const tgtId = getEndpointId(linkObj.target)
      const isSelected = selectedEdge?.id === conn.id
      const inFocus =
        !hasFocus || (focusNodeIds.has(srcId) && focusNodeIds.has(tgtId)) || isSelected

      const baseWidth = 1.1 + conn.confidence * 1.9
      const lineWidth = (isSelected ? baseWidth + 1.2 : baseWidth) / globalScale
      const stroke = getEdgeColor(conn.type)

      ctx.save()
      ctx.globalAlpha = inFocus ? (isSelected ? 0.98 : 0.78) : 0.14
      ctx.strokeStyle = stroke
      ctx.lineWidth = lineWidth

      if (conn.type === 'contradiction') {
        ctx.setLineDash([6 / globalScale, 4 / globalScale])
      }

      ctx.beginPath()
      ctx.moveTo(src.x, src.y)
      ctx.lineTo(tgt.x, tgt.y)
      ctx.stroke()

      // Seta direcional discreta para relações de Evolução (antiga -> nova)
      if (conn.type === 'evolution' && inFocus) {
        ctx.setLineDash([])
        const angle = Math.atan2(tgt.y - src.y, tgt.x - src.x)
        const arrowLen = 6 / globalScale
        const tipX = tgt.x - Math.cos(angle) * 9
        const tipY = tgt.y - Math.sin(angle) * 9
        ctx.beginPath()
        ctx.moveTo(tipX, tipY)
        ctx.lineTo(
          tipX - arrowLen * Math.cos(angle - Math.PI / 6),
          tipY - arrowLen * Math.sin(angle - Math.PI / 6),
        )
        ctx.lineTo(
          tipX - arrowLen * Math.cos(angle + Math.PI / 6),
          tipY - arrowLen * Math.sin(angle + Math.PI / 6),
        )
        ctx.closePath()
        ctx.fillStyle = stroke
        ctx.fill()
      }

      ctx.restore()
    },
    [selectedEdge, hasFocus, focusNodeIds, getEdgeColor],
  )

  const selectedSourceNote = selectedEdge ? notesById.get(selectedEdge.source_note_id) : null
  const selectedTargetNote = selectedEdge ? notesById.get(selectedEdge.target_note_id) : null

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      <ForceGraph2D
        ref={fgRef}
        width={size.width}
        height={size.height}
        graphData={graphData}
        backgroundColor="rgba(0,0,0,0)"
        nodeId="id"
        nodeCanvasObject={drawNode}
        nodePointerAreaPaint={(nodeObj, color, ctx) => {
          const n = nodeObj as GraphNodeDatum & { x?: number; y?: number }
          ctx.fillStyle = color
          ctx.beginPath()
          ctx.arc(n.x ?? 0, n.y ?? 0, 11, 0, Math.PI * 2)
          ctx.fill()
        }}
        linkCanvasObject={drawLink}
        linkPointerAreaPaint={(linkObj, color, ctx) => {
          const l = linkObj as GraphLinkDatum
          const s = l.source as { x?: number; y?: number }
          const t = l.target as { x?: number; y?: number }
          if (typeof s?.x !== 'number' || typeof t?.x !== 'number') return
          ctx.strokeStyle = color
          ctx.lineWidth = 8
          ctx.beginPath()
          ctx.moveTo(s.x, s.y ?? 0)
          ctx.lineTo(t.x, t.y ?? 0)
          ctx.stroke()
        }}
        onNodeClick={(nodeObj) => {
          const n = nodeObj as GraphNodeDatum
          onSelectEdge(null)
          onSelectNote(n.id)
        }}
        onNodeHover={(nodeObj) => {
          const n = nodeObj as GraphNodeDatum | null
          setHoveredNodeId(n ? n.id : null)
        }}
        onLinkClick={(linkObj) => {
          const l = linkObj as GraphLinkDatum
          onSelectEdge(l.connection)
        }}
        onBackgroundClick={() => {
          onSelectEdge(null)
        }}
        cooldownTicks={120}
        d3AlphaDecay={0.03}
        d3VelocityDecay={0.32}
      />

      {/* Pill discreta quando há filtro de tema ativo */}
      {filters.themeFilter && (
        <div className="pointer-events-auto absolute top-12 right-4 z-20 2xl:top-4">
          <button
            type="button"
            onClick={onClearThemeFilter}
            className="press inline-flex max-w-[260px] items-center gap-1.5 rounded-full border border-border-strong bg-surface/90 px-3 py-1 font-mono text-caption text-foreground shadow-sm"
          >
            <span className="truncate">Tema: {filters.themeFilter}</span>
            <span aria-hidden>×</span>
          </button>
        </div>
      )}

      {/* Card flutuante de Aresta Selecionada — GlassCard live sobre o canvas (Plano 05 Seção 4A) */}
      {selectedEdge && (
        <div className="pointer-events-auto absolute top-4 left-4 z-20 w-[min(360px,calc(100%-32px))]">
          <GlassCard live className="max-h-[calc(100dvh-210px)] overflow-y-auto p-4">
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

      {/* Dock flutuante inferior esquerdo — material="clear" refratando o grafo, linha única 48px */}
      <div className="pointer-events-none absolute right-4 bottom-4 left-4 z-20 flex flex-wrap items-center gap-2 [&>*]:pointer-events-auto">
        <GlassButtonGroup
          size="lg"
          material="clear"
          aria-label="Controles do grafo"
        >
          <GlassButtonGroupItem aria-label="Aumentar zoom" onClick={handleZoomIn}>
            <HugeiconsIcon icon={ZoomInAreaIcon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Reduzir zoom" onClick={handleZoomOut}>
            <HugeiconsIcon icon={ZoomOutAreaIcon} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Enquadrar tudo" onClick={handleFitAll}>
            <HugeiconsIcon icon={Maximize01Icon} />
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

        {/* Filtros combinados via GlassMenu (altura 48px alinhada ao grupo) */}
        <GlassMenu>
          <GlassMenuTrigger aria-label="Filtros do grafo">
            <HugeiconsIcon icon={FilterIcon} />
            <span>Filtros</span>
          </GlassMenuTrigger>
          <GlassMenuContent side="top" align="start">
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
              <GlassMenuLabel>Colorir nós por</GlassMenuLabel>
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

        {/* Ajustes visuais via GlassPopover + RangeSlider + Switch (altura 48px) */}
        <GlassPopover from="bottom">
          <GlassPopoverTrigger aria-label="Ajustes visuais do grafo">
            <HugeiconsIcon icon={Settings01Icon} />
            <span>Visual</span>
          </GlassPopoverTrigger>
          <GlassPopoverContent over="edge" side="top" align="start" className="w-72">
            <GlassPopoverTitle>Visual do grafo</GlassPopoverTitle>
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
                label="Mostrar rótulos"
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
