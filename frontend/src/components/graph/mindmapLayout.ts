import type { NodeColorMode } from '@/hooks/useGraphFilters'
import type { AppTheme } from '@/hooks/useTheme'
import type { ConnectionRead, NoteRead } from '@/types/api'

export const CARD_WIDTH = 244
export const CARD_HEIGHT = 124
export const ISLAND_PAD_X = 20
export const ISLAND_HEADER_H = 56
export const ISLAND_PAD_BOTTOM = 24
const CARD_GAP_X = 24
const CARD_GAP_Y = 26
const ISLAND_GAP_X = 56
const ISLAND_GAP_Y = 52

export type NodeTier = 'hub' | 'standard' | 'compact'

export const NODE_DIMENSIONS: Record<NodeTier, { width: number; height: number }> = {
  hub: { width: 256, height: 132 },
  standard: { width: 244, height: 124 },
  compact: { width: 232, height: 112 },
}

// Paleta atmosférica suave e dessaturada para o brilho interno das ilhas de vidro
export const THEME_PALETTE_DARK = [
  '#8baad4',
  '#7fb5aa',
  '#9c95c9',
  '#89b3c4',
  '#8ea89c',
  '#a89bb8',
] as const

export const THEME_PALETTE_LIGHT = [
  '#5a7db0',
  '#4d8a7e',
  '#7269a6',
  '#558599',
  '#5d7d6f',
  '#7d6d91',
] as const

export function hashThemeIndex(text: string, modulo: number): number {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  }
  return hash % modulo
}

export function getThemeAccentColor(themeName: string, appTheme: AppTheme): string {
  const palette = appTheme === 'dark' ? THEME_PALETTE_DARK : THEME_PALETTE_LIGHT
  return palette[hashThemeIndex(themeName || 'Sem tema', palette.length)]
}

export function getNoteAccentColor(
  note: NoteRead,
  colorBy: NodeColorMode,
  appTheme: AppTheme,
): string {
  if (colorBy === 'source_type') {
    const dark = appTheme === 'dark'
    if (note.source_type === 'code') return dark ? '#a9b8cf' : '#586c8a'
    if (note.source_type === 'link') return dark ? '#8eb0d6' : '#4a7099'
    return dark ? '#cbd5e1' : '#475569'
  }
  return getThemeAccentColor(note.primary_theme || 'Sem tema', appTheme)
}

export function getNodeTier(note: NoteRead, degree: number): NodeTier {
  if (degree >= 3) return 'hub'
  if (degree === 0 || (note.source_type === 'link' && degree <= 1)) return 'compact'
  return 'standard'
}

export interface IslandPlacement {
  id: string
  themeName: string
  noteCount: number
  x: number
  y: number
  width: number
  height: number
  accentColor: string
}

export interface CardPlacement {
  noteId: string
  islandId: string
  themeName: string
  /** Posição absoluta no palco (para cálculo de arestas e centralização) */
  x: number
  y: number
  /** Posição relativa dentro da ilha pai (para subflow arrastável no React Flow) */
  relX: number
  relY: number
  width: number
  height: number
  degree: number
  tier: NodeTier
}

export interface ThemeIslandLayout {
  islands: IslandPlacement[]
  cards: Map<string, CardPlacement>
}

/**
 * Organiza as notas em Ilhas por Tema em Liquid Glass (pai/filho arrastáveis):
 * - Dentro de cada ilha, nós mais conectados (hubs) vêm primeiro com leve hierarquia de tamanho
 * - Cada ilha é um container móvel; cada card guarda sua posição relativa dentro da ilha
 * - Garante zero sobreposição entre cards e entre ilhas
 */
export function computeThemeIslandLayout(
  notes: NoteRead[],
  appTheme: AppTheme,
  edges: ConnectionRead[] = [],
): ThemeIslandLayout {
  if (notes.length === 0) {
    return { islands: [], cards: new Map() }
  }

  const visibleIds = new Set(notes.map((n) => n.id))
  const degreeMap = new Map<string, number>()

  for (const edge of edges) {
    if (!visibleIds.has(edge.source_note_id) || !visibleIds.has(edge.target_note_id)) continue
    degreeMap.set(edge.source_note_id, (degreeMap.get(edge.source_note_id) ?? 0) + 1)
    degreeMap.set(edge.target_note_id, (degreeMap.get(edge.target_note_id) ?? 0) + 1)
  }

  const grouped = new Map<string, NoteRead[]>()
  for (const note of notes) {
    const key = (note.primary_theme || 'Sem tema').trim() || 'Sem tema'
    const bucket = grouped.get(key)
    if (bucket) bucket.push(note)
    else grouped.set(key, [note])
  }

  // Temas maiores primeiro; dentro de cada ilha, nós mais conectados primeiro
  const orderedGroups = [...grouped.entries()]
    .map(([themeName, groupNotes]) => {
      const sortedNotes = [...groupNotes].sort((a, b) => {
        const diff = (degreeMap.get(b.id) ?? 0) - (degreeMap.get(a.id) ?? 0)
        if (diff !== 0) return diff
        return a.title.localeCompare(b.title, 'pt-BR')
      })
      return [themeName, sortedNotes] as const
    })
    .sort((a, b) => {
      if (b[1].length !== a[1].length) return b[1].length - a[1].length
      return a[0].localeCompare(b[0], 'pt-BR')
    })

  const islandCols = orderedGroups.length >= 5 ? 3 : Math.min(2, Math.max(1, orderedGroups.length))

  const specs = orderedGroups.map(([themeName, groupNotes]) => {
    const colsInIsland = groupNotes.length <= 1 ? 1 : 2
    const rowsInIsland = Math.ceil(groupNotes.length / colsInIsland)

    const items = groupNotes.map((note) => {
      const degree = degreeMap.get(note.id) ?? 0
      const tier = getNodeTier(note, degree)
      const dims = NODE_DIMENSIONS[tier]
      return { note, degree, tier, width: dims.width, height: dims.height }
    })

    // Calcula largura de cada coluna e altura de cada linha dentro da ilha para encaixe limpo
    const colWidths = Array.from({ length: colsInIsland }, () => 0)
    const rowHeights = Array.from({ length: rowsInIsland }, () => 0)

    items.forEach((item, idx) => {
      const c = idx % colsInIsland
      const r = Math.floor(idx / colsInIsland)
      colWidths[c] = Math.max(colWidths[c], item.width)
      rowHeights[r] = Math.max(rowHeights[r], item.height)
    })

    const innerWidth =
      colWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, colsInIsland - 1) * CARD_GAP_X
    const innerHeight =
      rowHeights.reduce((sum, h) => sum + h, 0) + Math.max(0, rowsInIsland - 1) * CARD_GAP_Y

    const width = ISLAND_PAD_X * 2 + innerWidth
    const height = ISLAND_HEADER_H + ISLAND_PAD_BOTTOM + innerHeight

    return {
      themeName,
      items,
      colsInIsland,
      colWidths,
      rowHeights,
      width,
      height,
      accentColor: getThemeAccentColor(themeName, appTheme),
    }
  })

  // Distribui as ilhas em colunas balanceadas por altura (masonry)
  const colMaxWidths = Array.from({ length: islandCols }, () => 0)
  const colHeights = Array.from({ length: islandCols }, () => 0)
  const assignedCol: number[] = []

  for (const spec of specs) {
    let targetCol = 0
    for (let c = 1; c < islandCols; c += 1) {
      if (colHeights[c] < colHeights[targetCol]) targetCol = c
    }
    assignedCol.push(targetCol)
    colMaxWidths[targetCol] = Math.max(colMaxWidths[targetCol], spec.width)
    colHeights[targetCol] += spec.height + ISLAND_GAP_Y
  }

  const colOffsetsX: number[] = []
  let cursorX = 0
  for (let c = 0; c < islandCols; c += 1) {
    colOffsetsX.push(cursorX)
    cursorX += colMaxWidths[c] + ISLAND_GAP_X
  }

  const colCursorY = Array.from({ length: islandCols }, () => 0)
  const islands: IslandPlacement[] = []
  const cards = new Map<string, CardPlacement>()

  specs.forEach((spec, idx) => {
    const col = assignedCol[idx]
    const islandId = `island:${spec.themeName}`
    const islandX = colOffsetsX[col]
    const islandY = colCursorY[col]
    colCursorY[col] += spec.height + ISLAND_GAP_Y

    islands.push({
      id: islandId,
      themeName: spec.themeName,
      noteCount: spec.items.length,
      x: islandX,
      y: islandY,
      width: spec.width,
      height: spec.height,
      accentColor: spec.accentColor,
    })

    // Offsets acumulados das colunas/linhas dentro da ilha
    const itemColX: number[] = []
    let cx = ISLAND_PAD_X
    for (let c = 0; c < spec.colsInIsland; c += 1) {
      itemColX.push(cx)
      cx += spec.colWidths[c] + CARD_GAP_X
    }

    const itemRowY: number[] = []
    let ry = ISLAND_HEADER_H
    for (let r = 0; r < spec.rowHeights.length; r += 1) {
      itemRowY.push(ry)
      ry += spec.rowHeights[r] + CARD_GAP_Y
    }

    spec.items.forEach((item, nIdx) => {
      const c = nIdx % spec.colsInIsland
      const r = Math.floor(nIdx / spec.colsInIsland)
      // Centraliza cards compactos dentro da célula para respiro visual equilibrado
      const relX = Math.round(itemColX[c] + (spec.colWidths[c] - item.width) / 2)
      const relY = Math.round(itemRowY[r] + (spec.rowHeights[r] - item.height) / 2)

      cards.set(item.note.id, {
        noteId: item.note.id,
        islandId,
        themeName: spec.themeName,
        x: islandX + relX,
        y: islandY + relY,
        relX,
        relY,
        width: item.width,
        height: item.height,
        degree: item.degree,
        tier: item.tier,
      })
    })
  })

  return { islands, cards }
}

/** Escolhe os lados mais naturais (esquerda/direita ou topo/base) entre dois nós. */
export function pickBestHandles(
  src: { x: number; y: number },
  tgt: { x: number; y: number },
): { sourceHandle: string; targetHandle: string } {
  const dx = tgt.x - src.x
  const dy = tgt.y - src.y

  if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
    return dx >= 0
      ? { sourceHandle: 's-right', targetHandle: 't-left' }
      : { sourceHandle: 's-left', targetHandle: 't-right' }
  }
  return dy >= 0
    ? { sourceHandle: 's-bottom', targetHandle: 't-top' }
    : { sourceHandle: 's-top', targetHandle: 't-bottom' }
}

interface BoxRect {
  x: number
  y: number
  width: number
  height: number
}

function rectsOverlap(a: BoxRect, b: BoxRect, gapX: number, gapY: number): boolean {
  return (
    a.x < b.x + b.width + gapX &&
    a.x + a.width + gapX > b.x &&
    a.y < b.y + b.height + gapY &&
    a.y + a.height + gapY > b.y
  )
}

function findFreeCardSlot(
  preferredX: number,
  preferredY: number,
  width: number,
  height: number,
  occupied: BoxRect[],
  islandInnerRight: number,
): { x: number; y: number } {
  const gapX = 18
  const gapY = 16
  const fits = (x: number, y: number) =>
    !occupied.some((box) => rectsOverlap({ x, y, width, height }, box, gapX, gapY))

  if (fits(preferredX, preferredY)) {
    return { x: preferredX, y: preferredY }
  }

  // Varre posições organizadas dentro da largura da ilha (expandindo para baixo se preciso)
  const colStep = Math.max(120, Math.round(width + CARD_GAP_X))
  const rowStep = Math.max(72, Math.round(height + CARD_GAP_Y))
  const maxCols = Math.max(1, Math.floor((islandInnerRight - ISLAND_PAD_X + CARD_GAP_X) / colStep))

  for (let row = 0; row < 24; row += 1) {
    const y = ISLAND_HEADER_H + row * rowStep
    for (let col = 0; col < maxCols; col += 1) {
      const x = ISLAND_PAD_X + col * colStep
      if (fits(x, y)) return { x, y }
    }
  }

  // Fallback garantido: logo abaixo do card mais baixo da ilha
  const maxBottom = occupied.reduce((acc, box) => Math.max(acc, box.y + box.height), ISLAND_HEADER_H)
  return { x: ISLAND_PAD_X, y: Math.round(maxBottom + CARD_GAP_Y) }
}

function findFreeIslandSpot(
  preferredX: number,
  preferredY: number,
  width: number,
  height: number,
  occupied: BoxRect[],
): { x: number; y: number } {
  const gapX = 36
  const gapY = 36
  const fits = (x: number, y: number) =>
    !occupied.some((box) => rectsOverlap({ x, y, width, height }, box, gapX, gapY))

  if (fits(preferredX, preferredY)) {
    return { x: preferredX, y: preferredY }
  }

  // Busca espiral determinística ao redor da posição desejada para achar o espaço livre mais próximo
  const stepX = Math.max(180, Math.round((width + ISLAND_GAP_X) / 2))
  const stepY = Math.max(140, Math.round((height + ISLAND_GAP_Y) / 2))

  for (let ring = 1; ring <= 14; ring += 1) {
    for (let dy = -ring; dy <= ring; dy += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue
        const cx = Math.round(preferredX + dx * stepX)
        const cy = Math.round(preferredY + dy * stepY)
        if (cy < -40) continue
        if (fits(cx, cy)) return { x: cx, y: cy }
      }
    }
  }

  // Fallback garantido: à direita da ilha mais distante
  const maxRight = occupied.reduce((acc, box) => Math.max(acc, box.x + box.width), 0)
  return { x: Math.round(maxRight + ISLAND_GAP_X), y: Math.max(0, preferredY) }
}

export interface ResolvedMindMapLayout {
  islands: IslandPlacement[]
  cards: Map<string, CardPlacement>
}

/**
 * Garante que nenhum card novo nem nenhuma ilha nova (ou expandida) caia sobre
 * elementos já existentes, mesmo após o usuário arrastar ilhas ou cards manualmente.
 */
export function resolveNonOverlappingLayout(
  base: ThemeIslandLayout,
  manualIslandPositions: Record<string, { x: number; y: number }>,
  manualCardRelPositions: Record<string, { x: number; y: number }>,
): ResolvedMindMapLayout {
  const resolvedCards = new Map<string, CardPlacement>()
  const sizedIslands: IslandPlacement[] = []

  // 1. Resolve cards dentro de cada ilha (preservando posições arrastadas pelo usuário)
  for (const island of base.islands) {
    const islandCards = [...base.cards.values()].filter((c) => c.islandId === island.id)
    const manualCards = islandCards.filter((c) => Boolean(manualCardRelPositions[c.noteId]))
    const autoCards = islandCards.filter((c) => !manualCardRelPositions[c.noteId])

    const occupied: BoxRect[] = []
    let neededWidth = island.width
    let neededHeight = island.height

    for (const card of manualCards) {
      const mPos = manualCardRelPositions[card.noteId]
      const relX = Math.max(16, Math.round(mPos.x))
      const relY = Math.max(ISLAND_HEADER_H - 4, Math.round(mPos.y))
      occupied.push({ x: relX, y: relY, width: card.width, height: card.height })
      neededWidth = Math.max(neededWidth, relX + card.width + ISLAND_PAD_X)
      neededHeight = Math.max(neededHeight, relY + card.height + ISLAND_PAD_BOTTOM)
      resolvedCards.set(card.noteId, { ...card, relX, relY })
    }

    for (const card of autoCards) {
      const slot = findFreeCardSlot(
        card.relX,
        card.relY,
        card.width,
        card.height,
        occupied,
        neededWidth - ISLAND_PAD_X,
      )
      occupied.push({ x: slot.x, y: slot.y, width: card.width, height: card.height })
      neededWidth = Math.max(neededWidth, slot.x + card.width + ISLAND_PAD_X)
      neededHeight = Math.max(neededHeight, slot.y + card.height + ISLAND_PAD_BOTTOM)
      resolvedCards.set(card.noteId, { ...card, relX: slot.x, relY: slot.y })
    }

    sizedIslands.push({
      ...island,
      width: neededWidth,
      height: neededHeight,
    })
  }

  // 2. Resolve posições das ilhas (preservando ilhas arrastadas e deslocando novas/colidentes para espaço livre)
  const manualIslands = sizedIslands.filter((i) => Boolean(manualIslandPositions[i.id]))
  const autoIslands = sizedIslands.filter((i) => !manualIslandPositions[i.id])

  const occupiedIslands: BoxRect[] = []
  const finalIslandMap = new Map<string, IslandPlacement>()

  for (const island of manualIslands) {
    const mPos = manualIslandPositions[island.id]
    const finalIsland = { ...island, x: Math.round(mPos.x), y: Math.round(mPos.y) }
    occupiedIslands.push({
      x: finalIsland.x,
      y: finalIsland.y,
      width: finalIsland.width,
      height: finalIsland.height,
    })
    finalIslandMap.set(island.id, finalIsland)
  }

  for (const island of autoIslands) {
    const spot = findFreeIslandSpot(island.x, island.y, island.width, island.height, occupiedIslands)
    const finalIsland = { ...island, x: spot.x, y: spot.y }
    occupiedIslands.push({
      x: finalIsland.x,
      y: finalIsland.y,
      width: finalIsland.width,
      height: finalIsland.height,
    })
    finalIslandMap.set(island.id, finalIsland)
  }

  const finalIslands = sizedIslands.map((i) => finalIslandMap.get(i.id)!)

  // 3. Atualiza coordenadas absolutas dos cards com a posição final das ilhas
  for (const [id, card] of resolvedCards.entries()) {
    const parent = finalIslandMap.get(card.islandId)
    if (!parent) continue
    resolvedCards.set(id, {
      ...card,
      x: parent.x + card.relX,
      y: parent.y + card.relY,
    })
  }

  return { islands: finalIslands, cards: resolvedCards }
}
