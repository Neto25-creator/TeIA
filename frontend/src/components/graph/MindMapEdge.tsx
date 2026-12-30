import { memo } from 'react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useViewportStore,
  type Edge,
  type EdgeProps,
  type ViewportStore,
} from '@xyflow/react'

import { useMindMapHighlight } from '@/components/graph/MindMapHighlightContext'
import type { ConnectionRead, ConnectionType } from '@/types/api'

export interface MindMapEdgeData extends Record<string, unknown> {
  connection: ConnectionRead
}

export type MindMapFlowEdge = Edge<MindMapEdgeData, 'mindmapEdge'>

const EDGE_SHORT_LABELS: Record<ConnectionType, string> = {
  complement: 'Correlação',
  thematic: 'Afinidade',
  evolution: 'Evolução',
  contradiction: 'Conflito',
}

/**
 * Conexões silenciosas diferenciadas por forma (não por cores berrantes):
 * - Correlação/Afinidade: curva contínua prateada translúcida (1px em repouso)
 * - Evolução: gradiente direcional (fosco na origem → luminoso no destino) + micro-pulso sutil
 * - Conflito: tracejada com toque âmbar discreto (única cor quente do grafo)
 */
const selectEdgeBadgeZoom = (s: ViewportStore) => s.transform[2] >= 1.02

export const MindMapEdge = memo(function MindMapEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<MindMapFlowEdge>) {
  const showBadgeAtZoom = useViewportStore(selectEdgeBadgeZoom)
  const { theme, hasFocus, focusNodeIds, selectedEdgeId, hoveredEdgeId } = useMindMapHighlight()

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: 0.34,
  })

  if (!data) {
    return <BaseEdge id={id} path={edgePath} />
  }

  const { connection } = data
  const isDark = theme === 'dark'
  const isSelected = selectedEdgeId === connection.id
  const isHovered = hoveredEdgeId === connection.id
  const endpointsInFocus =
    hasFocus &&
    focusNodeIds.has(connection.source_note_id) &&
    focusNodeIds.has(connection.target_note_id)

  const isHighlighted = isSelected || isHovered || endpointsInFocus
  const isDimmed = hasFocus && !isHighlighted

  const isEvolution = connection.type === 'evolution'
  const isContradiction = connection.type === 'contradiction'

  // Paleta silenciosa: prata/ardósia em repouso, filete azul sutil no foco/hover/evolução, âmbar só em conflito
  const silverRgb = isDark ? '226, 232, 240' : '15, 23, 42'
  const blueRgb = isDark ? '96, 165, 250' : '37, 99, 235'
  const amberRgb = isDark ? '245, 158, 11' : '217, 119, 6'
  const gradientId = `mmv-evo-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`

  const baseOpacity = isSelected
    ? 0.92
    : isHighlighted
      ? 0.78
      : isDimmed
        ? 0.05
        : isContradiction
          ? 0.34
          : 0.16

  const strokeWidth = isSelected ? 1.75 : isHighlighted ? 1.45 : 1

  const strokeValue = isEvolution
    ? `url(#${gradientId})`
    : isContradiction
      ? `rgba(${amberRgb}, ${baseOpacity})`
      : isHighlighted
        ? `rgba(${blueRgb}, ${baseOpacity})`
        : `rgba(${silverRgb}, ${baseOpacity})`

  // Etiquetas só aparecem em foco próximo ou seleção/hover (silenciosas em repouso)
  const showBadge = isSelected || isHovered || (endpointsInFocus && showBadgeAtZoom)

  return (
    <>
      {isEvolution && (
        <defs>
          <linearGradient
            id={gradientId}
            gradientUnits="userSpaceOnUse"
            x1={sourceX}
            y1={sourceY}
            x2={targetX}
            y2={targetY}
          >
            <stop
              offset="0%"
              stopColor={`rgb(${isHighlighted ? blueRgb : silverRgb})`}
              stopOpacity={isDimmed ? 0.03 : isHighlighted ? 0.28 : 0.07}
            />
            <stop
              offset="100%"
              stopColor={`rgb(${isHighlighted ? blueRgb : silverRgb})`}
              stopOpacity={isDimmed ? 0.07 : isSelected ? 0.95 : isHighlighted ? 0.85 : 0.36}
            />
          </linearGradient>
        </defs>
      )}

      <BaseEdge
        id={id}
        path={edgePath}
        interactionWidth={18}
        style={{
          stroke: strokeValue,
          strokeWidth,
          strokeDasharray: isContradiction ? '5 5' : undefined,
          strokeLinecap: 'round',
          transition: 'stroke-opacity 200ms ease, stroke-width 200ms ease',
        }}
      />

      {/* Micro-pulso luminoso sutil na direção da evolução (sem ponta de seta pesada) */}
      {isEvolution && !isDimmed && (
        <path
          d={edgePath}
          fill="none"
          pointerEvents="none"
          className="edge-evolution-pulse"
          style={{
            stroke: `rgba(${isHighlighted ? blueRgb : silverRgb}, ${isHighlighted ? 0.72 : 0.22})`,
            strokeWidth: isHighlighted ? 1.5 : 1,
            strokeDasharray: '4 32',
            strokeLinecap: 'round',
          }}
        />
      )}

      {showBadge && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'none',
            }}
            className="nodrag nopan z-10"
          >
            <span
              className="inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] tracking-wide backdrop-blur-md"
              style={{
                backgroundColor: isDark ? 'rgba(12, 14, 18, 0.72)' : 'rgba(255, 255, 255, 0.78)',
                borderColor: isContradiction
                  ? `rgba(${amberRgb}, 0.45)`
                  : isDark
                    ? 'rgba(255, 255, 255, 0.14)'
                    : 'rgba(15, 23, 42, 0.12)',
                color: isContradiction
                  ? isDark
                    ? '#fbbf24'
                    : '#b45309'
                  : isDark
                    ? 'rgba(244, 244, 245, 0.85)'
                    : 'rgba(15, 23, 42, 0.78)',
              }}
            >
              {EDGE_SHORT_LABELS[connection.type]}
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
})
