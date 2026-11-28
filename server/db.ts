import Database from 'better-sqlite3';
import crypto from 'crypto';
import type {
  AppSettings,
  AspectRatio,
  CaptionPresetId,
  CaptionStyleConfig,
  Clip,
  ClipStatus,
  JobStatus,
  JobType,
  OutputQuality,
  ProcessingJob,
  Project,
  ProjectStatus,
  ReframeMode,
  TranscriptSegment,
} from '../shared/types';
import { resolveCaptionConfig } from '../shared/clipValidation';
import { DB_PATH, ensureStorageDirectories } from './config';

ensureStorageDirectories();

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    duration REAL NOT NULL DEFAULT 0,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    fps REAL NOT NULL DEFAULT 0,
    video_codec TEXT NOT NULL DEFAULT 'unknown',
    audio_codec TEXT,
    bitrate INTEGER NOT NULL DEFAULT 0,
    thumbnail_filename TEXT,
    source_url TEXT,
    status TEXT NOT NULL DEFAULT 'uploaded',
    error_message TEXT,
    transcript_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS clips (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'ai',
    title TEXT NOT NULL,
    hook TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Highlight',
    opening_text TEXT NOT NULL DEFAULT '',
    engagement_score INTEGER,
    start_sec REAL NOT NULL,
    end_sec REAL NOT NULL,
    duration REAL NOT NULL,
    transcript_text TEXT NOT NULL DEFAULT '',
    segments_json TEXT NOT NULL DEFAULT '[]',
    aspect_ratio TEXT NOT NULL DEFAULT '9:16',
    reframe_mode TEXT NOT NULL DEFAULT 'smart_crop',
    focal_x REAL NOT NULL DEFAULT 0.5,
    quality TEXT NOT NULL DEFAULT 'balanced',
    caption_enabled INTEGER NOT NULL DEFAULT 1,
    caption_preset TEXT NOT NULL DEFAULT 'bold_highlight',
    caption_config_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'suggested',
    progress INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    output_filename TEXT,
    thumbnail_filename TEXT,
    output_size INTEGER,
    selected INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    clip_id TEXT,
    type TEXT NOT NULL,
    status TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    step_label TEXT NOT NULL DEFAULT '',
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_clips_project ON clips(project_id);
  CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id);
  CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
`);

// Idempotent migration for existing SQLite databases created before YouTube import support
const projectColumns = db.prepare('PRAGMA table_info(projects)').all() as Array<{ name: string }>;
if (!projectColumns.some((c) => c.name === 'source_url')) {
  db.exec('ALTER TABLE projects ADD COLUMN source_url TEXT');
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultAspectRatio: '9:16',
  defaultReframeMode: 'smart_crop',
  defaultQuality: 'balanced',
  defaultCaptionPreset: 'bold_highlight',
  defaultCaptionEnabled: true,
  preferredClipDurationSec: 45,
};

interface ProjectRow {
  id: string;
  title: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  video_codec: string;
  audio_codec: string | null;
  bitrate: number;
  thumbnail_filename: string | null;
  source_url: string | null;
  status: string;
  error_message: string | null;
  transcript_json: string;
  created_at: string;
  updated_at: string;
  clip_count?: number;
  rendered_clip_count?: number;
}

interface ClipRow {
  id: string;
  project_id: string;
  project_title?: string;
  source: string;
  title: string;
  hook: string;
  description: string;
  reason: string;
  category: string;
  opening_text: string;
  engagement_score: number | null;
  start_sec: number;
  end_sec: number;
  duration: number;
  transcript_text: string;
  segments_json: string;
  aspect_ratio: string;
  reframe_mode: string;
  focal_x: number;
  quality: string;
  caption_enabled: number;
  caption_preset: string;
  caption_config_json: string;
  status: string;
  progress: number;
  error_message: string | null;
  output_filename: string | null;
  thumbnail_filename: string | null;
  output_size: number | null;
  selected: number;
  created_at: string;
  updated_at: string;
}

interface JobRow {
  id: string;
  project_id: string;
  project_title?: string;
  clip_id: string | null;
  clip_title?: string | null;
  type: string;
  status: string;
  progress: number;
  step_label: string;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapProjectRow(row: ProjectRow): Project {
  return {
    id: row.id,
    title: row.title,
    originalFilename: row.original_filename,
    storedFilename: row.stored_filename,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    duration: row.duration,
    width: row.width,
    height: row.height,
    fps: row.fps,
    videoCodec: row.video_codec,
    audioCodec: row.audio_codec,
    bitrate: row.bitrate,
    thumbnailUrl: row.thumbnail_filename ? `/api/media/thumb/project/${row.id}` : null,
    videoUrl: `/api/media/video/${row.id}`,
    sourceUrl: row.source_url ?? null,
    status: row.status as ProjectStatus,
    errorMessage: row.error_message,
    transcript: safeJsonParse<TranscriptSegment[]>(row.transcript_json, []),
    clipCount: row.clip_count ?? 0,
    renderedClipCount: row.rendered_clip_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapClipRow(row: ClipRow): Clip {
  const preset = (row.caption_preset || 'bold_highlight') as CaptionPresetId;
  const parsedOverrides = safeJsonParse<Partial<CaptionStyleConfig>>(row.caption_config_json, {});
  return {
    id: row.id,
    projectId: row.project_id,
    projectTitle: row.project_title,
    source: row.source === 'manual' ? 'manual' : 'ai',
    title: row.title,
    hook: row.hook,
    description: row.description,
    reason: row.reason,
    category: row.category,
    openingText: row.opening_text,
    engagementScore: row.engagement_score,
    startSec: row.start_sec,
    endSec: row.end_sec,
    duration: row.duration,
    transcriptText: row.transcript_text,
    segments: safeJsonParse<TranscriptSegment[]>(row.segments_json, []),
    aspectRatio: (row.aspect_ratio || '9:16') as AspectRatio,
    reframeMode: (row.reframe_mode || 'smart_crop') as ReframeMode,
    focalX: Number.isFinite(row.focal_x) ? row.focal_x : 0.5,
    quality: (row.quality || 'balanced') as OutputQuality,
    captionEnabled: Boolean(row.caption_enabled),
    captionPreset: preset,
    captionConfig: resolveCaptionConfig(preset, parsedOverrides),
    status: row.status as ClipStatus,
    progress: row.progress,
    errorMessage: row.error_message,
    outputUrl: row.output_filename ? `/api/media/clip/${row.id}?t=${encodeURIComponent(row.updated_at)}` : null,
    downloadUrl: row.output_filename ? `/api/clips/${row.id}/download` : null,
    thumbnailUrl: row.thumbnail_filename ? `/api/media/thumb/clip/${row.id}?t=${encodeURIComponent(row.updated_at)}` : null,
    outputSize: row.output_size,
    selected: Boolean(row.selected),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapJobRow(row: JobRow): ProcessingJob {
  return {
    id: row.id,
    projectId: row.project_id,
    projectTitle: row.project_title,
    clipId: row.clip_id,
    clipTitle: row.clip_title ?? null,
    type: row.type as JobType,
    status: row.status as JobStatus,
    progress: row.progress,
    stepLabel: row.step_label,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getAppSettings(): AppSettings {
  const row = db
    .prepare('SELECT value_json FROM settings WHERE key = ?')
    .get('app_settings') as { value_json: string } | undefined;
  if (!row) return { ...DEFAULT_APP_SETTINGS };
  return {
    ...DEFAULT_APP_SETTINGS,
    ...safeJsonParse<Partial<AppSettings>>(row.value_json, {}),
  };
}

export function saveAppSettings(partial: Partial<AppSettings>): AppSettings {
  const merged: AppSettings = {
    ...getAppSettings(),
    ...partial,
  };
  db.prepare(
    'INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json'
  ).run('app_settings', JSON.stringify(merged));
  return merged;
}

export function listProjects(): Project[] {
  const rows = db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) AS clip_count,
        (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.status = 'completed' AND c.output_filename IS NOT NULL) AS rendered_clip_count
       FROM projects p
       ORDER BY p.created_at DESC`
    )
    .all() as ProjectRow[];
  return rows.map(mapProjectRow);
}

export function getProjectRaw(id: string): ProjectRow | undefined {
  return db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) AS clip_count,
        (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.status = 'completed' AND c.output_filename IS NOT NULL) AS rendered_clip_count
       FROM projects p
       WHERE p.id = ?`
    )
    .get(id) as ProjectRow | undefined;
}

export function getProjectById(id: string): Project | null {
  const row = getProjectRaw(id);
  return row ? mapProjectRow(row) : null;
}

export interface CreateProjectInput {
  id: string;
  title: string;
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  fileSize: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  bitrate: number;
  thumbnailFilename: string | null;
}

export function createProject(input: CreateProjectInput): Project {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO projects (
      id, title, original_filename, stored_filename, mime_type, file_size,
      duration, width, height, fps, video_codec, audio_codec, bitrate,
      thumbnail_filename, status, error_message, transcript_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploaded', NULL, '[]', ?, ?)`
  ).run(
    input.id,
    input.title,
    input.originalFilename,
    input.storedFilename,
    input.mimeType,
    input.fileSize,
    input.duration,
    input.width,
    input.height,
    input.fps,
    input.videoCodec,
    input.audioCodec,
    input.bitrate,
    input.thumbnailFilename,
    now,
    now
  );
  return getProjectById(input.id)!;
}

export function createYoutubePendingProject(input: {
  id: string;
  title: string;
  sourceUrl: string;
  originalFilename: string;
}): Project {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO projects (
      id, title, original_filename, stored_filename, mime_type, file_size,
      duration, width, height, fps, video_codec, audio_codec, bitrate,
      thumbnail_filename, source_url, status, error_message, transcript_json, created_at, updated_at
    ) VALUES (?, ?, ?, '', 'video/mp4', 0, 0, 0, 0, 0, 'pending', NULL, 0, NULL, ?, 'downloading', NULL, '[]', ?, ?)`
  ).run(input.id, input.title, input.originalFilename, input.sourceUrl, now, now);
  return getProjectById(input.id)!;
}

export function finalizeYoutubeProject(
  id: string,
  data: {
    title?: string;
    storedFilename: string;
    fileSize: number;
    duration: number;
    width: number;
    height: number;
    fps: number;
    videoCodec: string;
    audioCodec: string | null;
    bitrate: number;
    thumbnailFilename: string | null;
  }
): Project | null {
  const existing = getProjectRaw(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE projects SET
      title = ?,
      stored_filename = ?,
      mime_type = 'video/mp4',
      file_size = ?,
      duration = ?,
      width = ?,
      height = ?,
      fps = ?,
      video_codec = ?,
      audio_codec = ?,
      bitrate = ?,
      thumbnail_filename = ?,
      status = 'uploaded',
      error_message = NULL,
      updated_at = ?
     WHERE id = ?`
  ).run(
    data.title?.trim() || existing.title,
    data.storedFilename,
    data.fileSize,
    data.duration,
    data.width,
    data.height,
    data.fps,
    data.videoCodec,
    data.audioCodec,
    data.bitrate,
    data.thumbnailFilename,
    now,
    id
  );
  return getProjectById(id);
}

export function updateProjectStatus(
  id: string,
  status: ProjectStatus,
  errorMessage: string | null = null
): void {
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE projects SET status = ?, error_message = ?, updated_at = ? WHERE id = ?'
  ).run(status, errorMessage, now, id);
}

export function updateProjectTranscript(id: string, transcript: TranscriptSegment[]): void {
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE projects SET transcript_json = ?, updated_at = ? WHERE id = ?'
  ).run(JSON.stringify(transcript), now, id);
}

export function deleteProjectRecord(id: string): {
  storedFilename: string | null;
  thumbnailFilename: string | null;
  clipOutputs: string[];
  clipThumbnails: string[];
} | null {
  const project = getProjectRaw(id);
  if (!project) return null;

  const clipFiles = db
    .prepare('SELECT output_filename, thumbnail_filename FROM clips WHERE project_id = ?')
    .all(id) as Array<{ output_filename: string | null; thumbnail_filename: string | null }>;

  db.prepare('DELETE FROM projects WHERE id = ?').run(id);

  return {
    storedFilename: project.stored_filename,
    thumbnailFilename: project.thumbnail_filename,
    clipOutputs: clipFiles
      .map((c) => c.output_filename)
      .filter((f): f is string => Boolean(f)),
    clipThumbnails: clipFiles
      .map((c) => c.thumbnail_filename)
      .filter((f): f is string => Boolean(f)),
  };
}

export function listClipsByProject(projectId: string): Clip[] {
  const rows = db
    .prepare(
      `SELECT c.*, p.title AS project_title
       FROM clips c
       JOIN projects p ON p.id = c.project_id
       WHERE c.project_id = ?
       ORDER BY COALESCE(c.engagement_score, 0) DESC, c.start_sec ASC`
    )
    .all(projectId) as ClipRow[];
  return rows.map(mapClipRow);
}

export function listAllClips(onlyRendered = false): Clip[] {
  const query = onlyRendered
    ? `SELECT c.*, p.title AS project_title
       FROM clips c
       JOIN projects p ON p.id = c.project_id
       WHERE c.status = 'completed' AND c.output_filename IS NOT NULL
       ORDER BY c.updated_at DESC`
    : `SELECT c.*, p.title AS project_title
       FROM clips c
       JOIN projects p ON p.id = c.project_id
       ORDER BY c.updated_at DESC`;
  const rows = db.prepare(query).all() as ClipRow[];
  return rows.map(mapClipRow);
}

export function getClipRaw(id: string): ClipRow | undefined {
  return db
    .prepare(
      `SELECT c.*, p.title AS project_title
       FROM clips c
       JOIN projects p ON p.id = c.project_id
       WHERE c.id = ?`
    )
    .get(id) as ClipRow | undefined;
}

export function getClipById(id: string): Clip | null {
  const row = getClipRaw(id);
  return row ? mapClipRow(row) : null;
}

export interface CreateClipInput {
  projectId: string;
  source: 'ai' | 'manual';
  title: string;
  hook?: string;
  description?: string;
  reason?: string;
  category?: string;
  openingText?: string;
  engagementScore?: number | null;
  startSec: number;
  endSec: number;
  duration: number;
  transcriptText?: string;
  segments?: TranscriptSegment[];
  aspectRatio?: AspectRatio;
  reframeMode?: ReframeMode;
  focalX?: number;
  quality?: OutputQuality;
  captionEnabled?: boolean;
  captionPreset?: CaptionPresetId;
  captionConfig?: Partial<CaptionStyleConfig>;
  selected?: boolean;
}

export function createClip(input: CreateClipInput): Clip {
  const settings = getAppSettings();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const preset = input.captionPreset ?? settings.defaultCaptionPreset;
  const captionConfig = resolveCaptionConfig(preset, input.captionConfig);

  db.prepare(
    `INSERT INTO clips (
      id, project_id, source, title, hook, description, reason, category,
      opening_text, engagement_score, start_sec, end_sec, duration,
      transcript_text, segments_json, aspect_ratio, reframe_mode, focal_x,
      quality, caption_enabled, caption_preset, caption_config_json,
      status, progress, error_message, output_filename, thumbnail_filename,
      output_size, selected, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      'suggested', 0, NULL, NULL, NULL,
      NULL, ?, ?, ?
    )`
  ).run(
    id,
    input.projectId,
    input.source,
    input.title,
    input.hook ?? '',
    input.description ?? '',
    input.reason ?? '',
    input.category ?? 'Highlight',
    input.openingText ?? '',
    input.engagementScore ?? null,
    input.startSec,
    input.endSec,
    input.duration,
    input.transcriptText ?? '',
    JSON.stringify(input.segments ?? []),
    input.aspectRatio ?? settings.defaultAspectRatio,
    input.reframeMode ?? settings.defaultReframeMode,
    input.focalX ?? 0.5,
    input.quality ?? settings.defaultQuality,
    (input.captionEnabled ?? settings.defaultCaptionEnabled) ? 1 : 0,
    preset,
    JSON.stringify(captionConfig),
    (input.selected ?? true) ? 1 : 0,
    now,
    now
  );

  return getClipById(id)!;
}

export function deleteAiClipsForProject(projectId: string): Array<{
  outputFilename: string | null;
  thumbnailFilename: string | null;
}> {
  const rows = db
    .prepare(
      "SELECT output_filename, thumbnail_filename FROM clips WHERE project_id = ? AND source = 'ai'"
    )
    .all(projectId) as Array<{
    output_filename: string | null;
    thumbnail_filename: string | null;
  }>;
  db.prepare("DELETE FROM clips WHERE project_id = ? AND source = 'ai'").run(projectId);
  return rows.map((r) => ({
    outputFilename: r.output_filename,
    thumbnailFilename: r.thumbnail_filename,
  }));
}

export interface UpdateClipInput {
  title?: string;
  hook?: string;
  description?: string;
  category?: string;
  openingText?: string;
  startSec?: number;
  endSec?: number;
  duration?: number;
  transcriptText?: string;
  segments?: TranscriptSegment[];
  aspectRatio?: AspectRatio;
  reframeMode?: ReframeMode;
  focalX?: number;
  quality?: OutputQuality;
  captionEnabled?: boolean;
  captionPreset?: CaptionPresetId;
  captionConfig?: CaptionStyleConfig;
  selected?: boolean;
}

export function updateClip(id: string, patch: UpdateClipInput): Clip | null {
  const existing = getClipById(id);
  if (!existing) return null;

  const preset = patch.captionPreset ?? existing.captionPreset;
  const mergedCaptionConfig = patch.captionConfig
    ? resolveCaptionConfig(preset, patch.captionConfig)
    : patch.captionPreset
      ? resolveCaptionConfig(preset)
      : existing.captionConfig;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE clips SET
      title = ?,
      hook = ?,
      description = ?,
      category = ?,
      opening_text = ?,
      start_sec = ?,
      end_sec = ?,
      duration = ?,
      transcript_text = ?,
      segments_json = ?,
      aspect_ratio = ?,
      reframe_mode = ?,
      focal_x = ?,
      quality = ?,
      caption_enabled = ?,
      caption_preset = ?,
      caption_config_json = ?,
      selected = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    patch.title ?? existing.title,
    patch.hook ?? existing.hook,
    patch.description ?? existing.description,
    patch.category ?? existing.category,
    patch.openingText ?? existing.openingText,
    patch.startSec ?? existing.startSec,
    patch.endSec ?? existing.endSec,
    patch.duration ?? existing.duration,
    patch.transcriptText ?? existing.transcriptText,
    JSON.stringify(patch.segments ?? existing.segments),
    patch.aspectRatio ?? existing.aspectRatio,
    patch.reframeMode ?? existing.reframeMode,
    patch.focalX ?? existing.focalX,
    patch.quality ?? existing.quality,
    (patch.captionEnabled ?? existing.captionEnabled) ? 1 : 0,
    preset,
    JSON.stringify(mergedCaptionConfig),
    (patch.selected ?? existing.selected) ? 1 : 0,
    now,
    id
  );

  return getClipById(id);
}

export function updateClipRenderState(
  id: string,
  state: {
    status: ClipStatus;
    progress?: number;
    errorMessage?: string | null;
    outputFilename?: string | null;
    thumbnailFilename?: string | null;
    outputSize?: number | null;
  }
): void {
  const now = new Date().toISOString();
  const existing = getClipRaw(id);
  if (!existing) return;
  db.prepare(
    `UPDATE clips SET
      status = ?,
      progress = ?,
      error_message = ?,
      output_filename = ?,
      thumbnail_filename = ?,
      output_size = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    state.status,
    state.progress ?? existing.progress,
    state.errorMessage !== undefined ? state.errorMessage : existing.error_message,
    state.outputFilename !== undefined ? state.outputFilename : existing.output_filename,
    state.thumbnailFilename !== undefined ? state.thumbnailFilename : existing.thumbnail_filename,
    state.outputSize !== undefined ? state.outputSize : existing.output_size,
    now,
    id
  );
}

export function deleteClipRecord(id: string): {
  outputFilename: string | null;
  thumbnailFilename: string | null;
} | null {
  const row = getClipRaw(id);
  if (!row) return null;
  db.prepare('DELETE FROM clips WHERE id = ?').run(id);
  return {
    outputFilename: row.output_filename,
    thumbnailFilename: row.thumbnail_filename,
  };
}

export function createJob(input: {
  projectId: string;
  clipId?: string | null;
  type: JobType;
  stepLabel: string;
}): ProcessingJob {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO jobs (id, project_id, clip_id, type, status, progress, step_label, error_message, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'queued', 0, ?, NULL, ?, ?)`
  ).run(id, input.projectId, input.clipId ?? null, input.type, input.stepLabel, now, now);
  return getJobById(id)!;
}

export function getJobById(id: string): ProcessingJob | null {
  const row = db
    .prepare(
      `SELECT j.*, p.title AS project_title, c.title AS clip_title
       FROM jobs j
       LEFT JOIN projects p ON p.id = j.project_id
       LEFT JOIN clips c ON c.id = j.clip_id
       WHERE j.id = ?`
    )
    .get(id) as JobRow | undefined;
  return row ? mapJobRow(row) : null;
}

export function updateJob(
  id: string,
  patch: {
    status?: JobStatus;
    progress?: number;
    stepLabel?: string;
    errorMessage?: string | null;
  }
): void {
  const existing = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined;
  if (!existing) return;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE jobs SET status = ?, progress = ?, step_label = ?, error_message = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    patch.status ?? existing.status,
    patch.progress ?? existing.progress,
    patch.stepLabel ?? existing.step_label,
    patch.errorMessage !== undefined ? patch.errorMessage : existing.error_message,
    now,
    id
  );
}

export function listRecentJobs(limit = 25): ProcessingJob[] {
  const rows = db
    .prepare(
      `SELECT j.*, p.title AS project_title, c.title AS clip_title
       FROM jobs j
       LEFT JOIN projects p ON p.id = j.project_id
       LEFT JOIN clips c ON c.id = j.clip_id
       ORDER BY j.created_at DESC
       LIMIT ?`
    )
    .all(limit) as JobRow[];
  return rows.map(mapJobRow);
}

export function countActiveJobs(): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM jobs
       WHERE status IN ('queued', 'uploading', 'downloading', 'analyzing', 'transcribing', 'discovering_clips', 'generating_captions', 'rendering')`
    )
    .get() as { cnt: number };
  return row.cnt;
}

export function getCountsSummary(): {
  projectCount: number;
  clipCount: number;
  renderedClipCount: number;
} {
  const p = db.prepare('SELECT COUNT(*) AS cnt FROM projects').get() as { cnt: number };
  const c = db.prepare('SELECT COUNT(*) AS cnt FROM clips').get() as { cnt: number };
  const r = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM clips WHERE status = 'completed' AND output_filename IS NOT NULL"
    )
    .get() as { cnt: number };
  return {
    projectCount: p.cnt,
    clipCount: c.cnt,
    renderedClipCount: r.cnt,
  };
}

/**
 * Mark any interrupted in-progress jobs from a previous server crash as failed so the user can retry them cleanly.
 */
export function markInterruptedJobsOnStartup(): void {
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE jobs
     SET status = 'failed', error_message = 'Interrupted by server restart. Click Retry to run again.', updated_at = ?
     WHERE status IN ('queued', 'downloading', 'analyzing', 'transcribing', 'discovering_clips', 'generating_captions', 'rendering')`
  ).run(now);
}
