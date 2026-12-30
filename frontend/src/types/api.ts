/** Contratos TypeScript espelhados 1:1 dos schemas Pydantic/OpenAPI do backend. */

export type SourceType = 'text' | 'code' | 'link'

export type NoteStatus = 'pending' | 'processing' | 'ready' | 'short_content' | 'failed'

export type ConnectionType = 'complement' | 'thematic' | 'evolution' | 'contradiction'

export type ConnectionOrigin = 'ai' | 'user'

export type ConnectionStatus =
  | 'active'
  | 'resolved_evolution'
  | 'resolved_context'
  | 'dismissed'

export type ConflictResolution = 'resolved_evolution' | 'resolved_context' | 'dismissed'

export interface DecisionRecord {
  discarded_note_id: string
  discarded_title: string
  discarded_summary: string | null
  justification: string
  decided_at: string
}

export interface NoteRead {
  id: string
  title: string
  content: string
  summary: string | null
  source_type: SourceType
  source_url: string | null
  code_language: string | null
  primary_theme: string | null
  concepts: string[]
  status: NoteStatus
  error_message: string | null
  is_demo: boolean
  archived?: boolean
  decisions?: DecisionRecord[]
  created_at: string
  updated_at: string
}

export interface NoteConnectionPeer {
  id: string
  type: ConnectionType
  confidence: number
  justification: string
  origin: ConnectionOrigin
  status: ConnectionStatus
  direction: 'outgoing' | 'incoming'
  peer_note_id: string
  peer_note_title: string
  peer_note_summary: string | null
  peer_note_theme: string | null
  created_at: string
}

export interface NoteDetail extends NoteRead {
  connections: NoteConnectionPeer[]
  open_contradictions_count: number
}

export interface NoteCreatePayload {
  title?: string | null
  content?: string | null
  source_type: SourceType
  source_url?: string | null
  code_language?: string | null
}

export interface NoteUpdatePayload {
  title?: string | null
  content?: string | null
  source_url?: string | null
  code_language?: string | null
}

export interface ConnectionRead {
  id: string
  source_note_id: string
  target_note_id: string
  type: ConnectionType
  confidence: number
  justification: string
  origin: ConnectionOrigin
  status: ConnectionStatus
  created_at: string
}

export interface ConnectionUpdatePayload {
  confirm?: boolean
  resolution?: ConflictResolution
  chosen_note_id?: string
}

export interface SupportingNoteRef {
  id: string
  title: string
  primary_theme: string | null
}

export interface ConflictAdviceResponse {
  connection_id: string
  recommended_option: 'A' | 'B' | 'both'
  recommended_note_id: string | null
  reasoning: string
  tradeoffs: string
  supporting_notes: SupportingNoteRef[]
}

export interface ThemeCluster {
  name: string
  note_ids: string[]
  count: number
}

export interface ConflictsSummary {
  open_count: number
  resolved_count: number
  open_connection_ids: string[]
}

export interface GraphStats {
  total_notes: number
  total_connections: number
  open_conflicts: number
  is_demo_active: boolean
}

export interface GraphResponse {
  nodes: NoteRead[]
  edges: ConnectionRead[]
  themes: ThemeCluster[]
  conflicts: ConflictsSummary
  stats: GraphStats
}

export interface CitedNoteRead {
  id: string
  title: string
  summary: string | null
  primary_theme: string | null
  similarity: number
  is_graph_neighbor: boolean
}

export interface ConflictAlertRead {
  connection_id: string
  source_note_id: string
  source_title: string
  target_note_id: string
  target_title: string
  justification: string
}

export interface QueryResponse {
  answer: string
  found_context: boolean
  max_similarity: number
  cited_notes: CitedNoteRead[]
  conflict_alerts: string[]
  related_conflicts: ConflictAlertRead[]
}

export interface HealthResponse {
  status: 'ok'
  database: 'ok'
  version: string
  notes_count: number
  open_conflicts: number
  demo_active: boolean
  free_notes_limit?: number
  free_notes_remaining?: number
  free_queries_limit?: number
  free_queries_remaining?: number
}

export interface DemoResetResponse {
  status: 'reset'
  notes_created: number
  connections_created: number
  contradictions_count: number
}

export interface WorkspaceClearResponse {
  status: 'cleared'
  notes_deleted: number
}

export type AiProviderName = 'gemini' | 'openai' | 'claude' | 'deepseek'

export interface UserAiSettingsRead {
  configured: boolean
  provider: AiProviderName | null
  key_hint: string | null
  updated_at: string | null
}

export interface UserAiSettingsUpdate {
  provider: AiProviderName
  api_key: string
}

export type SSEEventType =
  | 'connected'
  | 'note.processing'
  | 'note.processed'
  | 'note.retrying'
  | 'note.failed'
  | 'worker.paused'
  | 'demo.reset'
  | 'workspace.cleared'

export interface SSEEventPayload {
  type: SSEEventType
  data: Record<string, unknown>
}
