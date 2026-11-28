export type ProjectStatus =
  | 'uploading'
  | 'downloading'
  | 'uploaded'
  | 'analyzing'
  | 'transcribing'
  | 'discovering_clips'
  | 'completed'
  | 'failed';

export type ClipStatus =
  | 'suggested'
  | 'queued'
  | 'generating_captions'
  | 'rendering'
  | 'completed'
  | 'failed';

export type JobStatus =
  | 'queued'
  | 'uploading'
  | 'downloading'
  | 'uploaded'
  | 'analyzing'
  | 'transcribing'
  | 'discovering_clips'
  | 'generating_captions'
  | 'rendering'
  | 'completed'
  | 'failed';

export type JobType = 'import_youtube' | 'analyze_video' | 'render_clip';

export type AspectRatio = '9:16' | '16:9' | '1:1';

export type ReframeMode = 'smart_crop' | 'split_screen' | 'center_crop' | 'fit_blur';

export type OutputQuality = 'high' | 'balanced' | 'fast';

export type CaptionPresetId =
  | 'clean'
  | 'bold_highlight'
  | 'viral_large'
  | 'minimal_pro'
  | 'custom';

export type CaptionPosition = 'top' | 'middle' | 'bottom';

export interface CaptionStyleConfig {
  preset: CaptionPresetId;
  fontFamily: string;
  fontSize: number;
  textColor: string;
  highlightColor: string;
  position: CaptionPosition;
  backgroundStyle: 'none' | 'outline' | 'box';
  outlineWidth: number;
  bold: boolean;
  uppercase: boolean;
  maxWordsPerLine: number;
}

export interface TranscriptWord {
  word: string;
  startSec: number;
  endSec: number;
}

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  speaker?: string;
  words?: TranscriptWord[];
}

export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
  bitrate: number;
  fileSize: number;
}

export interface Project {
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
  thumbnailUrl: string | null;
  videoUrl: string;
  sourceUrl: string | null;
  status: ProjectStatus;
  errorMessage: string | null;
  transcript: TranscriptSegment[];
  clipCount: number;
  renderedClipCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Clip {
  id: string;
  projectId: string;
  projectTitle?: string;
  source: 'ai' | 'manual';
  title: string;
  hook: string;
  description: string;
  reason: string;
  category: string;
  openingText: string;
  engagementScore: number | null;
  startSec: number;
  endSec: number;
  duration: number;
  transcriptText: string;
  segments: TranscriptSegment[];
  aspectRatio: AspectRatio;
  reframeMode: ReframeMode;
  focalX: number; // 0.0 (left) to 1.0 (right)
  quality: OutputQuality;
  captionEnabled: boolean;
  captionPreset: CaptionPresetId;
  captionConfig: CaptionStyleConfig;
  status: ClipStatus;
  progress: number;
  errorMessage: string | null;
  outputUrl: string | null;
  downloadUrl: string | null;
  thumbnailUrl: string | null;
  outputSize: number | null;
  selected: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessingJob {
  id: string;
  projectId: string;
  projectTitle?: string;
  clipId: string | null;
  clipTitle?: string | null;
  type: JobType;
  status: JobStatus;
  progress: number;
  stepLabel: string;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FfmpegStatus {
  available: boolean;
  ffmpegPath: string | null;
  ffprobePath: string | null;
  ffmpegVersion: string | null;
  ffprobeVersion: string | null;
  hasLibass: boolean;
  error: string | null;
  windowsInstallGuide: string[];
}

export interface StorageStats {
  totalBytes: number;
  uploadsBytes: number;
  clipsBytes: number;
  thumbnailsBytes: number;
  subtitlesBytes: number;
  exportsBytes: number;
  projectCount: number;
  clipCount: number;
  renderedClipCount: number;
}

export type BinaryDiscoverySource =
  | 'env'
  | 'path'
  | 'windows_default'
  | 'local_bin'
  | 'python_module';

export interface YtdlpStatus {
  available: boolean;
  binaryPath: string | null;
  version: string | null;
  source: BinaryDiscoverySource | null;
  error: string | null;
  windowsInstallGuide: string[];
}

export interface YoutubePreview {
  videoId: string;
  canonicalUrl: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
  durationSec: number | null;
}

export interface RuntimeEnvironmentInfo {
  platform: string;
  arch: string;
  nodeVersion: string;
  storageDir: string;
}

export interface SystemHealth {
  ok: boolean;
  timestamp: string;
  runtime: RuntimeEnvironmentInfo;
  ffmpeg: FfmpegStatus;
  ytdlp: YtdlpStatus;
  geminiConfigured: boolean;
  geminiModel: string;
  storage: StorageStats;
  activeJobs: number;
}

export interface AppSettings {
  defaultAspectRatio: AspectRatio;
  defaultReframeMode: ReframeMode;
  defaultQuality: OutputQuality;
  defaultCaptionPreset: CaptionPresetId;
  defaultCaptionEnabled: boolean;
  preferredClipDurationSec: number;
}
