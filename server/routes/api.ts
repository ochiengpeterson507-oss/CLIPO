import { ZipArchive } from 'archiver';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import type {
  AppSettings,
  AspectRatio,
  CaptionPresetId,
  CaptionStyleConfig,
  OutputQuality,
  ReframeMode,
  StorageStats,
  SystemHealth,
  TranscriptSegment,
} from '../../shared/types';
import {
  extractClipTranscript,
  resolveCaptionConfig,
  validateClipRange,
} from '../../shared/clipValidation';
import { parseYoutubeUrl } from '../../shared/youtubeUrl';
import { sanitizeErrorMessage } from '../../shared/youtubeDiagnostics';
import {
  ALLOWED_VIDEO_EXTENSIONS,
  ALLOWED_VIDEO_MIMES,
  CLIPS_DIR,
  EXPORTS_DIR,
  GEMINI_MODEL,
  MAX_UPLOAD_BYTES,
  STORAGE_ROOT,
  SUBTITLES_DIR,
  THUMBNAILS_DIR,
  UPLOADS_DIR,
  ensureStorageDirectories,
  getDirectorySizeBytes,
  resolveSafeStoragePath,
  safeUnlink,
  sanitizeDownloadFilename,
} from '../config';
import {
  countActiveJobs,
  createClip,
  createProject,
  createYoutubePendingProject,
  deleteClipRecord,
  deleteProjectRecord,
  getAppSettings,
  getClipById,
  getClipRaw,
  getCountsSummary,
  getJobById,
  getProjectById,
  getProjectRaw,
  listAllClips,
  listClipsByProject,
  listProjects,
  listRecentJobs,
  saveAppSettings,
  updateClip,
} from '../db';
import {
  checkFfmpegInstallation,
  generateThumbnail,
  probeVideo,
} from '../services/ffmpeg';
import { isGeminiConfigured } from '../services/gemini';
import { jobQueue } from '../services/jobQueue';
import { checkYtdlpInstallation, fetchYoutubePreview } from '../services/youtube';

ensureStorageDirectories();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureStorageDirectories();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
      cb(
        new Error(
          `Unsupported file type "${ext || 'unknown'}". Allowed formats: ${Array.from(ALLOWED_VIDEO_EXTENSIONS).join(', ')}`
        )
      );
      return;
    }
    if (file.mimetype && !ALLOWED_VIDEO_MIMES.has(file.mimetype)) {
      cb(new Error(`Unsupported MIME type "${file.mimetype}".`));
      return;
    }
    cb(null, true);
  },
});

function computeStorageStats(): StorageStats {
  const uploadsBytes = getDirectorySizeBytes(UPLOADS_DIR);
  const clipsBytes = getDirectorySizeBytes(CLIPS_DIR);
  const thumbnailsBytes = getDirectorySizeBytes(THUMBNAILS_DIR);
  const subtitlesBytes = getDirectorySizeBytes(SUBTITLES_DIR);
  const exportsBytes = getDirectorySizeBytes(EXPORTS_DIR);
  const counts = getCountsSummary();

  return {
    totalBytes: uploadsBytes + clipsBytes + thumbnailsBytes + subtitlesBytes + exportsBytes,
    uploadsBytes,
    clipsBytes,
    thumbnailsBytes,
    subtitlesBytes,
    exportsBytes,
    projectCount: counts.projectCount,
    clipCount: counts.clipCount,
    renderedClipCount: counts.renderedClipCount,
  };
}

function streamVideoWithRanges(req: Request, res: Response, filePath: string, mimeType: string): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Media file not found on disk.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || end >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': mimeType || 'video/mp4',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': mimeType || 'video/mp4',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  }
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Health check & system diagnostics
  router.get('/health', async (req, res) => {
    const forceRefresh = req.query.refresh === 'true';
    try {
      const [ffmpeg, ytdlp] = await Promise.all([
        checkFfmpegInstallation(forceRefresh),
        checkYtdlpInstallation(forceRefresh),
      ]);
      const health: SystemHealth = {
        ok: true,
        timestamp: new Date().toISOString(),
        runtime: {
          platform: process.platform,
          arch: process.arch,
          nodeVersion: process.version,
          storageDir: STORAGE_ROOT,
        },
        ffmpeg,
        ytdlp,
        geminiConfigured: isGeminiConfigured(),
        geminiModel: GEMINI_MODEL,
        storage: computeStorageStats(),
        activeJobs: countActiveJobs(),
      };
      res.json(health);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? sanitizeErrorMessage(err.message) : 'Health check failed.',
      });
    }
  });

  // App settings
  router.get('/settings', (_req, res) => {
    res.json(getAppSettings());
  });

  router.put('/settings', (req, res) => {
    const body = req.body as Partial<AppSettings>;
    const validAspect = new Set<AspectRatio>(['9:16', '16:9', '1:1']);
    const validReframe = new Set<ReframeMode>([
      'smart_crop',
      'split_screen',
      'center_crop',
      'fit_blur',
    ]);
    const validQuality = new Set<OutputQuality>(['high', 'balanced', 'fast']);
    const validPreset = new Set<CaptionPresetId>([
      'clean',
      'bold_highlight',
      'viral_large',
      'minimal_pro',
      'custom',
    ]);

    const patch: Partial<AppSettings> = {};
    if (body.defaultAspectRatio && validAspect.has(body.defaultAspectRatio)) {
      patch.defaultAspectRatio = body.defaultAspectRatio;
    }
    if (body.defaultReframeMode && validReframe.has(body.defaultReframeMode)) {
      patch.defaultReframeMode = body.defaultReframeMode;
    }
    if (body.defaultQuality && validQuality.has(body.defaultQuality)) {
      patch.defaultQuality = body.defaultQuality;
    }
    if (body.defaultCaptionPreset && validPreset.has(body.defaultCaptionPreset)) {
      patch.defaultCaptionPreset = body.defaultCaptionPreset;
    }
    if (typeof body.defaultCaptionEnabled === 'boolean') {
      patch.defaultCaptionEnabled = body.defaultCaptionEnabled;
    }
    if (
      typeof body.preferredClipDurationSec === 'number' &&
      body.preferredClipDurationSec >= 5 &&
      body.preferredClipDurationSec <= 180
    ) {
      patch.preferredClipDurationSec = Math.round(body.preferredClipDurationSec);
    }

    res.json(saveAppSettings(patch));
  });

  // List projects
  router.get('/projects', (_req, res) => {
    res.json({ projects: listProjects() });
  });

  // Get single project + its clips + jobs
  router.get('/projects/:id', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const clips = listClipsByProject(project.id);
    const jobs = listRecentJobs(25).filter((j) => j.projectId === project.id);
    res.json({ project, clips, jobs });
  });

  // Upload a new video and create a project
  router.post('/projects/upload', (req, res) => {
    upload.single('video')(req, res, async (uploadErr) => {
      if (uploadErr) {
        const message =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? `File exceeds maximum upload limit of ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`
            : uploadErr instanceof Error
              ? uploadErr.message
              : 'Video upload failed.';
        res.status(400).json({ error: message });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No video file was provided in the "video" field.' });
        return;
      }

      const storedPath = resolveSafeStoragePath(UPLOADS_DIR, file.filename);

      try {
        const ffmpegStatus = await checkFfmpegInstallation();
        if (!ffmpegStatus.available) {
          safeUnlink(file.filename, UPLOADS_DIR);
          res.status(503).json({
            error:
              'FFmpeg/FFprobe is not installed or not available on PATH. Please install FFmpeg before uploading videos.',
            ffmpeg: ffmpegStatus,
          });
          return;
        }

        const metadata = await probeVideo(storedPath);
        const projectId = crypto.randomUUID();
        const thumbFilename = `project_${projectId}.jpg`;
        const thumbPath = resolveSafeStoragePath(THUMBNAILS_DIR, thumbFilename);

        let createdThumb: string | null = null;
        try {
          await generateThumbnail(
            storedPath,
            thumbPath,
            Math.min(1.5, Math.max(0, metadata.duration * 0.15))
          );
          createdThumb = thumbFilename;
        } catch {
          createdThumb = null;
        }

        const rawTitle =
          typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const defaultTitle = path
          .basename(file.originalname, path.extname(file.originalname))
          .replace(/[_\-]+/g, ' ')
          .trim();
        const title = (rawTitle || defaultTitle || 'Untitled Video').slice(0, 120);

        const ext = path.extname(file.originalname).toLowerCase();
        const mimeByExt: Record<string, string> = {
          '.mp4': 'video/mp4',
          '.m4v': 'video/mp4',
          '.mov': 'video/quicktime',
          '.webm': 'video/webm',
          '.mkv': 'video/x-matroska',
          '.avi': 'video/x-msvideo',
        };
        const resolvedMime =
          file.mimetype && file.mimetype !== 'application/octet-stream'
            ? file.mimetype
            : mimeByExt[ext] || 'video/mp4';

        const project = createProject({
          id: projectId,
          title,
          originalFilename: file.originalname,
          storedFilename: file.filename,
          mimeType: resolvedMime,
          fileSize: metadata.fileSize || file.size,
          duration: metadata.duration,
          width: metadata.width,
          height: metadata.height,
          fps: metadata.fps,
          videoCodec: metadata.videoCodec,
          audioCodec: metadata.audioCodec,
          bitrate: metadata.bitrate,
          thumbnailFilename: createdThumb,
        });

        res.status(201).json({ project });
      } catch (err) {
        safeUnlink(file.filename, UPLOADS_DIR);
        const message =
          err instanceof Error ? err.message : 'Failed to process uploaded video.';
        res.status(400).json({ error: message });
      }
    });
  });

  // Fetch validated YouTube video preview metadata (title, channel, thumbnail)
  router.post('/projects/youtube/info', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const parsed = parseYoutubeUrl(rawUrl);
    if (!parsed.valid) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    try {
      const preview = await fetchYoutubePreview(parsed.canonicalUrl);
      res.json({ preview });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? sanitizeErrorMessage(err.message, 'Unable to fetch YouTube preview.')
            : 'Unable to fetch YouTube preview.',
      });
    }
  });

  // Create a project from a YouTube link and start background download + FFprobe
  router.post('/projects/youtube', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';

    const parsed = parseYoutubeUrl(rawUrl);
    if (!parsed.valid) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const [ffmpegStatus, ytdlpStatus] = await Promise.all([
      checkFfmpegInstallation(),
      checkYtdlpInstallation(true),
    ]);

    if (!ffmpegStatus.available) {
      res.status(503).json({
        error:
          'FFmpeg/FFprobe is required to merge and inspect imported YouTube videos. Install via "winget install Gyan.FFmpeg" on Windows and retry.',
        ffmpeg: ffmpegStatus,
      });
      return;
    }

    if (!ytdlpStatus.available) {
      res.status(503).json({
        error:
          'yt-dlp is not installed or not accessible by the backend. On Windows, run "winget install yt-dlp.yt-dlp" (or set YTDLP_PATH in .env) and retry.',
        ytdlp: ytdlpStatus,
      });
      return;
    }

    let resolvedTitle = rawTitle;
    if (!resolvedTitle) {
      try {
        const preview = await fetchYoutubePreview(parsed.canonicalUrl);
        resolvedTitle = preview.title;
      } catch {
        resolvedTitle = `YouTube Video (${parsed.videoId})`;
      }
    }

    const project = createYoutubePendingProject({
      id: crypto.randomUUID(),
      title: resolvedTitle.slice(0, 120),
      sourceUrl: parsed.canonicalUrl,
      originalFilename: `youtube_${parsed.videoId}.mp4`,
    });

    const job = jobQueue.enqueueImportYoutube(project.id);
    res.status(202).json({ project, job });
  });

  // Delete project and its associated media files
  router.delete('/projects/:id', (req, res) => {
    const deleted = deleteProjectRecord(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    safeUnlink(deleted.storedFilename, UPLOADS_DIR);
    safeUnlink(deleted.thumbnailFilename, THUMBNAILS_DIR);
    for (const f of deleted.clipOutputs) safeUnlink(f, CLIPS_DIR);
    for (const t of deleted.clipThumbnails) safeUnlink(t, THUMBNAILS_DIR);

    res.json({ ok: true });
  });

  // Trigger Gemini AI video analysis (non-blocking job)
  router.post('/projects/:id/analyze', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (!isGeminiConfigured()) {
      res.status(400).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to your local .env file (or Settings > Secrets) and restart the server to run AI video analysis.',
      });
      return;
    }

    const job = jobQueue.enqueueAnalyzeProject(project.id);
    res.status(202).json({ job });
  });

  // Create a manual clip range inside a project
  router.post('/projects/:id/clips', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const body = req.body as {
      title?: string;
      hook?: string;
      startSec?: number;
      endSec?: number;
      transcriptText?: string;
      aspectRatio?: AspectRatio;
      reframeMode?: ReframeMode;
      focalX?: number;
      quality?: OutputQuality;
      captionEnabled?: boolean;
      captionPreset?: CaptionPresetId;
      category?: string;
    };

    const range = validateClipRange(
      Number(body.startSec),
      Number(body.endSec),
      project.duration,
      0.5
    );
    if (!range.valid) {
      res.status(400).json({ error: range.error });
      return;
    }

    const extractedSegments = extractClipTranscript(
      project.transcript,
      range.startSec,
      range.endSec
    );
    const manualText = typeof body.transcriptText === 'string' ? body.transcriptText.trim() : '';
    const segments: TranscriptSegment[] =
      extractedSegments.length > 0
        ? extractedSegments
        : manualText
          ? [
              {
                id: crypto.randomUUID(),
                startSec: 0,
                endSec: range.duration,
                text: manualText,
              },
            ]
          : [];

    const clip = createClip({
      projectId: project.id,
      source: 'manual',
      title: (body.title?.trim() || `Clip ${Math.round(range.startSec)}s–${Math.round(range.endSec)}s`).slice(0, 120),
      hook: body.hook?.trim().slice(0, 180) || '',
      description: 'Custom clip range created in studio editor.',
      reason: 'Manually selected by user.',
      category: body.category?.trim().slice(0, 50) || 'Custom',
      openingText: body.hook?.trim().slice(0, 120) || '',
      engagementScore: null,
      startSec: range.startSec,
      endSec: range.endSec,
      duration: range.duration,
      transcriptText: manualText || segments.map((s) => s.text).join(' '),
      segments,
      aspectRatio: body.aspectRatio,
      reframeMode: body.reframeMode,
      focalX: typeof body.focalX === 'number' ? Math.max(0, Math.min(1, body.focalX)) : 0.5,
      quality: body.quality,
      captionEnabled: body.captionEnabled,
      captionPreset: body.captionPreset,
      selected: true,
    });

    res.status(201).json({ clip });
  });

  // Batch render selected clips for a project
  router.post('/projects/:id/render-batch', async (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const ffmpegStatus = await checkFfmpegInstallation();
    if (!ffmpegStatus.available) {
      res.status(503).json({ error: 'FFmpeg is not installed on this system.', ffmpeg: ffmpegStatus });
      return;
    }

    const body = req.body as { clipIds?: string[] };
    const projectClips = listClipsByProject(project.id);
    const targetClips =
      Array.isArray(body.clipIds) && body.clipIds.length > 0
        ? projectClips.filter((c) => body.clipIds!.includes(c.id))
        : projectClips.filter((c) => c.selected);

    if (targetClips.length === 0) {
      res.status(400).json({ error: 'No clips selected for rendering.' });
      return;
    }

    const jobs = targetClips.map((c) => jobQueue.enqueueRenderClip(c.id));
    res.status(202).json({ jobs });
  });

  // Export all rendered clips of a project as a real ZIP archive
  router.get('/projects/:id/export-zip', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const clips = listClipsByProject(project.id).filter((c) => c.status === 'completed');
    const clipEntries: Array<{ filePath: string; archiveName: string }> = [];

    for (let i = 0; i < clips.length; i++) {
      const raw = getClipRaw(clips[i].id);
      if (!raw?.output_filename) continue;
      const safePath = resolveSafeStoragePath(CLIPS_DIR, raw.output_filename);
      if (fs.existsSync(safePath)) {
        const prefix = String(i + 1).padStart(2, '0');
        clipEntries.push({
          filePath: safePath,
          archiveName: `${prefix}_${sanitizeDownloadFilename(clips[i].title, '.mp4')}`,
        });
      }
    }

    if (clipEntries.length === 0) {
      res.status(400).json({ error: 'No rendered clips are available to export in this project.' });
      return;
    }

    const zipName = sanitizeDownloadFilename(`${project.title}_clips`, '.zip');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

    const archive = new ZipArchive({ zlib: { level: 5 } });
    archive.on('error', (err) => {
      if (!res.headersSent) {
        res.status(500).json({ error: `Failed to create ZIP archive: ${err.message}` });
      }
    });
    archive.pipe(res);

    for (const entry of clipEntries) {
      archive.file(entry.filePath, { name: entry.archiveName });
    }

    void archive.finalize();
  });

  // List all clips across projects
  router.get('/clips', (req, res) => {
    const renderedOnly = req.query.rendered === 'true';
    res.json({ clips: listAllClips(renderedOnly) });
  });

  // Update clip trim, format, reframing, caption config, or transcript
  router.patch('/clips/:id', (req, res) => {
    const existing = getClipById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Clip not found.' });
      return;
    }

    const project = getProjectById(existing.projectId);
    if (!project) {
      res.status(404).json({ error: 'Parent project not found.' });
      return;
    }

    const body = req.body as {
      title?: string;
      hook?: string;
      description?: string;
      category?: string;
      openingText?: string;
      startSec?: number;
      endSec?: number;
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
    };

    let startSec = existing.startSec;
    let endSec = existing.endSec;
    let duration = existing.duration;

    if (body.startSec !== undefined || body.endSec !== undefined) {
      const range = validateClipRange(
        body.startSec !== undefined ? Number(body.startSec) : existing.startSec,
        body.endSec !== undefined ? Number(body.endSec) : existing.endSec,
        project.duration,
        0.5
      );
      if (!range.valid) {
        res.status(400).json({ error: range.error });
        return;
      }
      startSec = range.startSec;
      endSec = range.endSec;
      duration = range.duration;
    }

    const nextPreset = body.captionPreset ?? existing.captionPreset;
    const nextCaptionConfig = body.captionConfig
      ? resolveCaptionConfig(nextPreset, { ...existing.captionConfig, ...body.captionConfig })
      : body.captionPreset
        ? resolveCaptionConfig(nextPreset)
        : existing.captionConfig;

    let nextSegments = body.segments ?? existing.segments;
    if (
      body.transcriptText !== undefined &&
      body.segments === undefined &&
      body.transcriptText.trim() !== existing.transcriptText.trim()
    ) {
      const lines = body.transcriptText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        nextSegments = [];
      } else {
        const segDur = duration / lines.length;
        nextSegments = lines.map((line, i) => ({
          id: crypto.randomUUID(),
          startSec: Math.round(i * segDur * 100) / 100,
          endSec: Math.round(Math.min(duration, (i + 1) * segDur) * 100) / 100,
          text: line,
        }));
      }
    }

    const updated = updateClip(existing.id, {
      title: body.title?.trim().slice(0, 120),
      hook: body.hook?.trim().slice(0, 180),
      description: body.description?.trim().slice(0, 500),
      category: body.category?.trim().slice(0, 50),
      openingText: body.openingText?.trim().slice(0, 120),
      startSec,
      endSec,
      duration,
      transcriptText: body.transcriptText,
      segments: nextSegments,
      aspectRatio: body.aspectRatio,
      reframeMode: body.reframeMode,
      focalX:
        typeof body.focalX === 'number'
          ? Math.max(0, Math.min(1, body.focalX))
          : undefined,
      quality: body.quality,
      captionEnabled: body.captionEnabled,
      captionPreset: nextPreset,
      captionConfig: nextCaptionConfig,
      selected: body.selected,
    });

    res.json({ clip: updated });
  });

  // Render or regenerate a single clip with FFmpeg
  router.post('/clips/:id/render', async (req, res) => {
    const clip = getClipById(req.params.id);
    if (!clip) {
      res.status(404).json({ error: 'Clip not found.' });
      return;
    }

    const ffmpegStatus = await checkFfmpegInstallation();
    if (!ffmpegStatus.available) {
      res.status(503).json({ error: 'FFmpeg is not installed on this system.', ffmpeg: ffmpegStatus });
      return;
    }

    const job = jobQueue.enqueueRenderClip(clip.id);
    res.status(202).json({ job });
  });

  // Download a rendered MP4 clip
  router.get('/clips/:id/download', (req, res) => {
    const raw = getClipRaw(req.params.id);
    if (!raw || !raw.output_filename) {
      res.status(404).json({ error: 'Rendered clip file is not available.' });
      return;
    }
    const safePath = resolveSafeStoragePath(CLIPS_DIR, raw.output_filename);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Rendered clip file not found on disk.' });
      return;
    }
    const filename = sanitizeDownloadFilename(raw.title, '.mp4');
    res.download(safePath, filename);
  });

  // Delete a clip and its rendered file
  router.delete('/clips/:id', (req, res) => {
    const deleted = deleteClipRecord(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Clip not found.' });
      return;
    }
    safeUnlink(deleted.outputFilename, CLIPS_DIR);
    safeUnlink(deleted.thumbnailFilename, THUMBNAILS_DIR);
    safeUnlink(`${req.params.id}.ass`, SUBTITLES_DIR);
    res.json({ ok: true });
  });

  // Jobs list, single job status, and retry
  router.get('/jobs', (_req, res) => {
    res.json({ jobs: listRecentJobs(30) });
  });

  router.get('/jobs/:id', (req, res) => {
    const job = getJobById(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    const project = getProjectById(job.projectId);
    res.json({ job, project });
  });

  router.post('/jobs/:id/retry', (req, res) => {
    try {
      const job = jobQueue.retryJob(req.params.id);
      res.status(202).json({ job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to retry job.' });
    }
  });

  // Storage cleanup (removes temporary export & subtitle cache files without touching original videos or rendered clips)
  router.post('/storage/cleanup', (_req, res) => {
    let removedFiles = 0;
    for (const dir of [EXPORTS_DIR, SUBTITLES_DIR]) {
      if (!fs.existsSync(dir)) continue;
      for (const entry of fs.readdirSync(dir)) {
        const target = resolveSafeStoragePath(dir, entry);
        try {
          if (fs.statSync(target).isFile()) {
            fs.unlinkSync(target);
            removedFiles++;
          }
        } catch {
          // ignore
        }
      }
    }
    res.json({ ok: true, removedFiles, storage: computeStorageStats() });
  });

  // Stream original uploaded project video with HTTP Range support
  router.get('/media/video/:projectId', (req, res) => {
    const raw = getProjectRaw(req.params.projectId);
    if (!raw || !raw.stored_filename) {
      res.status(404).json({ error: 'Project video is not ready yet or was not found.' });
      return;
    }
    const safePath = resolveSafeStoragePath(UPLOADS_DIR, raw.stored_filename);
    streamVideoWithRanges(req, res, safePath, raw.mime_type || 'video/mp4');
  });

  // Stream rendered MP4 clip with HTTP Range support
  router.get('/media/clip/:clipId', (req, res) => {
    const raw = getClipRaw(req.params.clipId);
    if (!raw || !raw.output_filename) {
      res.status(404).json({ error: 'Rendered clip not found.' });
      return;
    }
    const safePath = resolveSafeStoragePath(CLIPS_DIR, raw.output_filename);
    streamVideoWithRanges(req, res, safePath, 'video/mp4');
  });

  // Serve project or clip thumbnails
  router.get('/media/thumb/:type/:id', (req, res) => {
    const { type, id } = req.params;
    let filename: string | null = null;
    if (type === 'project') {
      filename = getProjectRaw(id)?.thumbnail_filename ?? null;
    } else if (type === 'clip') {
      filename = getClipRaw(id)?.thumbnail_filename ?? null;
    }
    if (!filename) {
      res.status(404).json({ error: 'Thumbnail not found.' });
      return;
    }
    const safePath = resolveSafeStoragePath(THUMBNAILS_DIR, filename);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Thumbnail file missing.' });
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(safePath).pipe(res);
  });

  return router;
}
