import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ProcessingJob } from '../../shared/types';
import { extractClipTranscript, validateClipRange } from '../../shared/clipValidation';
import {
  CLIPS_DIR,
  MAX_UPLOAD_BYTES,
  SUBTITLES_DIR,
  THUMBNAILS_DIR,
  UPLOADS_DIR,
  resolveSafeStoragePath,
  safeUnlink,
} from '../config';
import {
  createClip,
  createJob,
  deleteAiClipsForProject,
  finalizeYoutubeProject,
  getAppSettings,
  getClipById,
  getClipRaw,
  getJobById,
  getProjectById,
  getProjectRaw,
  updateClipRenderState,
  updateJob,
  updateProjectStatus,
  updateProjectTranscript,
} from '../db';
import {
  generateThumbnail,
  normalizeVideoForPlayback,
  probeVideo,
  renderClipWithFfmpeg,
} from './ffmpeg';
import { analyzeVideoWithGemini } from './gemini';
import { generateAssSubtitles } from './subtitles';
import { downloadYoutubeVideo } from './youtube';
import { isBrowserSafeVideoCodec, sanitizeErrorMessage } from '../../shared/youtubeDiagnostics';

class LocalJobQueue {
  private queue: string[] = [];
  private running = false;

  enqueueImportYoutube(projectId: string): ProcessingJob {
    const job = createJob({
      projectId,
      type: 'import_youtube',
      stepLabel: 'Queued YouTube video download',
    });
    updateProjectStatus(projectId, 'downloading', null);
    this.queue.push(job.id);
    void this.drain();
    return job;
  }

  enqueueAnalyzeProject(projectId: string): ProcessingJob {
    const job = createJob({
      projectId,
      type: 'analyze_video',
      stepLabel: 'Queued for Gemini AI video analysis',
    });
    updateProjectStatus(projectId, 'analyzing', null);
    this.queue.push(job.id);
    void this.drain();
    return job;
  }

  enqueueRenderClip(clipId: string): ProcessingJob {
    const clip = getClipById(clipId);
    if (!clip) {
      throw new Error('Clip not found.');
    }
    const job = createJob({
      projectId: clip.projectId,
      clipId: clip.id,
      type: 'render_clip',
      stepLabel: `Queued render for "${clip.title}"`,
    });
    updateClipRenderState(clip.id, {
      status: 'queued',
      progress: 0,
      errorMessage: null,
    });
    this.queue.push(job.id);
    void this.drain();
    return job;
  }

  retryJob(jobId: string): ProcessingJob {
    const existing = getJobById(jobId);
    if (!existing) {
      throw new Error('Job not found.');
    }
    if (existing.type === 'import_youtube') {
      return this.enqueueImportYoutube(existing.projectId);
    }
    if (existing.type === 'analyze_video') {
      return this.enqueueAnalyzeProject(existing.projectId);
    }
    if (existing.type === 'render_clip' && existing.clipId) {
      return this.enqueueRenderClip(existing.clipId);
    }
    throw new Error('This job cannot be retried.');
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const jobId = this.queue.shift()!;
        const job = getJobById(jobId);
        if (!job) continue;

        if (job.type === 'import_youtube') {
          await this.runImportYoutubeJob(job);
        } else if (job.type === 'analyze_video') {
          await this.runAnalyzeJob(job);
        } else if (job.type === 'render_clip') {
          await this.runRenderClipJob(job);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async runImportYoutubeJob(job: ProcessingJob): Promise<void> {
    const projectRaw = getProjectRaw(job.projectId);
    if (!projectRaw || !projectRaw.source_url) {
      updateJob(job.id, {
        status: 'failed',
        stepLabel: 'YouTube source URL missing',
        errorMessage: 'Project or YouTube URL was removed before download started.',
      });
      return;
    }

    const storedFilename = `${crypto.randomUUID()}.mp4`;
    const outputPath = resolveSafeStoragePath(UPLOADS_DIR, storedFilename);
    const normalizedTempName = `${crypto.randomUUID()}.compat.mp4`;
    const normalizedTempPath = resolveSafeStoragePath(UPLOADS_DIR, normalizedTempName);

    try {
      updateJob(job.id, {
        status: 'downloading',
        progress: 2,
        stepLabel: 'Connecting to YouTube...',
      });

      const downloadRes = await downloadYoutubeVideo(
        projectRaw.source_url,
        outputPath,
        MAX_UPLOAD_BYTES,
        (pct, label) => {
          updateJob(job.id, { status: 'downloading', progress: pct, stepLabel: label });
        }
      );

      updateJob(job.id, {
        status: 'downloading',
        progress: 88,
        stepLabel: 'Inspecting downloaded video with FFprobe...',
      });

      let metadata = await probeVideo(outputPath);

      // Guarantee browser HTML5 <video> playability if YouTube served AV1/VP9/Opus instead of H.264+AAC
      if (!isBrowserSafeVideoCodec(metadata.videoCodec, metadata.audioCodec)) {
        updateJob(job.id, {
          status: 'downloading',
          progress: 90,
          stepLabel: `Converting ${metadata.videoCodec}/${metadata.audioCodec || 'silent'} stream to browser-safe H.264 MP4...`,
        });

        await normalizeVideoForPlayback(
          outputPath,
          normalizedTempPath,
          metadata.duration,
          Boolean(metadata.audioCodec),
          (pct) => {
            const mapped = Math.min(96, 90 + Math.round(pct * 0.06));
            updateJob(job.id, {
              status: 'downloading',
              progress: mapped,
              stepLabel: `Optimizing video for smooth browser playback (${pct}%)...`,
            });
          }
        );

        fs.renameSync(normalizedTempPath, outputPath);
        metadata = await probeVideo(outputPath);
      }

      updateJob(job.id, {
        status: 'downloading',
        progress: 97,
        stepLabel: 'Generating project thumbnail...',
      });

      const thumbFilename = `project_${projectRaw.id}.jpg`;
      const thumbPath = resolveSafeStoragePath(THUMBNAILS_DIR, thumbFilename);
      let createdThumb: string | null = null;
      try {
        await generateThumbnail(
          outputPath,
          thumbPath,
          Math.min(1.5, Math.max(0, metadata.duration * 0.15))
        );
        createdThumb = thumbFilename;
      } catch {
        createdThumb = null;
      }

      const shouldUseResolvedTitle =
        downloadRes.resolvedTitle &&
        projectRaw.title.startsWith('YouTube Video (');

      finalizeYoutubeProject(projectRaw.id, {
        title: shouldUseResolvedTitle ? downloadRes.resolvedTitle : undefined,
        storedFilename,
        fileSize: metadata.fileSize || fs.statSync(outputPath).size,
        duration: metadata.duration,
        width: metadata.width,
        height: metadata.height,
        fps: metadata.fps,
        videoCodec: metadata.videoCodec,
        audioCodec: metadata.audioCodec,
        bitrate: metadata.bitrate,
        thumbnailFilename: createdThumb,
      });

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        stepLabel: 'YouTube video imported and ready for clipping',
        errorMessage: null,
      });
    } catch (err) {
      safeUnlink(storedFilename, UPLOADS_DIR);
      safeUnlink(normalizedTempName, UPLOADS_DIR);
      const rawMessage = err instanceof Error ? err.message : 'Failed to download YouTube video.';
      const message = sanitizeErrorMessage(rawMessage, 'Failed to download YouTube video.');
      updateProjectStatus(projectRaw.id, 'failed', message);
      updateJob(job.id, {
        status: 'failed',
        stepLabel: 'YouTube import failed',
        errorMessage: message,
      });
    }
  }

  private async runAnalyzeJob(job: ProcessingJob): Promise<void> {
    const projectRaw = getProjectRaw(job.projectId);
    if (!projectRaw) {
      updateJob(job.id, {
        status: 'failed',
        stepLabel: 'Project not found',
        errorMessage: 'Project was deleted before analysis started.',
      });
      return;
    }

    try {
      const videoPath = resolveSafeStoragePath(UPLOADS_DIR, projectRaw.stored_filename);
      if (!fs.existsSync(videoPath)) {
        throw new Error('Original uploaded video file is missing from local storage.');
      }

      const settings = getAppSettings();
      const result = await analyzeVideoWithGemini(
        {
          videoPath,
          mimeType: projectRaw.mime_type,
          videoDuration: projectRaw.duration,
          preferredClipDurationSec: settings.preferredClipDurationSec,
        },
        (stage, progress, label) => {
          updateProjectStatus(job.projectId, stage, null);
          updateJob(job.id, { status: stage, progress, stepLabel: label });
        }
      );

      updateProjectTranscript(job.projectId, result.transcript);

      // Replace previous AI-suggested clips while keeping user's manual clips intact
      const removedFiles = deleteAiClipsForProject(job.projectId);
      for (const rf of removedFiles) {
        safeUnlink(rf.outputFilename, CLIPS_DIR);
        safeUnlink(rf.thumbnailFilename, THUMBNAILS_DIR);
      }

      for (const suggestion of result.clips) {
        const clipSegments = extractClipTranscript(
          result.transcript,
          suggestion.startSec,
          suggestion.endSec
        );
        createClip({
          projectId: job.projectId,
          source: 'ai',
          title: suggestion.title,
          hook: suggestion.hook,
          description: suggestion.description,
          reason: suggestion.reason,
          category: suggestion.category,
          openingText: suggestion.openingText,
          engagementScore: suggestion.engagementScore,
          startSec: suggestion.startSec,
          endSec: suggestion.endSec,
          duration: suggestion.duration,
          transcriptText:
            suggestion.transcriptText || clipSegments.map((s) => s.text).join(' '),
          segments: clipSegments,
          focalX: suggestion.focalX,
          reframeMode: suggestion.reframeMode,
          selected: true,
        });
      }

      updateProjectStatus(job.projectId, 'completed', null);
      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        stepLabel: `Found ${result.clips.length} clip suggestion(s) and ${result.transcript.length} transcript segment(s)`,
        errorMessage: null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI analysis failed.';
      updateProjectStatus(job.projectId, 'failed', message);
      updateJob(job.id, {
        status: 'failed',
        stepLabel: 'AI analysis failed',
        errorMessage: message,
      });
    }
  }

  private async runRenderClipJob(job: ProcessingJob): Promise<void> {
    if (!job.clipId) return;
    const clip = getClipById(job.clipId);
    const clipRaw = getClipRaw(job.clipId);
    const project = getProjectById(job.projectId);
    const projectRaw = getProjectRaw(job.projectId);

    if (!clip || !clipRaw || !project || !projectRaw) {
      updateJob(job.id, {
        status: 'failed',
        stepLabel: 'Clip or project missing',
        errorMessage: 'Clip or parent project was removed before rendering.',
      });
      return;
    }

    let assPath: string | null = null;

    try {
      const range = validateClipRange(clip.startSec, clip.endSec, project.duration, 0.5);
      if (!range.valid) {
        throw new Error(range.error || 'Invalid clip timestamps.');
      }

      const inputPath = resolveSafeStoragePath(UPLOADS_DIR, projectRaw.stored_filename);
      if (!fs.existsSync(inputPath)) {
        throw new Error('Source video file is missing from local storage.');
      }

      if (clip.captionEnabled) {
        updateClipRenderState(clip.id, { status: 'generating_captions', progress: 10 });
        updateJob(job.id, {
          status: 'generating_captions',
          progress: 10,
          stepLabel: `Generating captions for "${clip.title}"`,
        });

        const segments =
          clip.segments.length > 0
            ? clip.segments
            : extractClipTranscript(project.transcript, range.startSec, range.endSec);

        const fallbackCaptionText = clip.transcriptText.trim() || clip.openingText.trim();
        if (segments.length > 0 || fallbackCaptionText.length > 0) {
          const assContent = generateAssSubtitles(
            segments,
            clip.captionConfig,
            clip.aspectRatio,
            fallbackCaptionText,
            range.duration
          );
          const assFile = `${clip.id}.ass`;
          assPath = resolveSafeStoragePath(SUBTITLES_DIR, assFile);
          fs.writeFileSync(assPath, assContent, 'utf8');
        }
      }

      updateClipRenderState(clip.id, { status: 'rendering', progress: 20 });
      updateJob(job.id, {
        status: 'rendering',
        progress: 20,
        stepLabel: `Encoding ${clip.aspectRatio} MP4 for "${clip.title}"`,
      });

      const outputFilename = `${clip.id}.mp4`;
      const tempOutputFilename = `${clip.id}.tmp.mp4`;
      const finalOutputPath = resolveSafeStoragePath(CLIPS_DIR, outputFilename);
      const tempOutputPath = resolveSafeStoragePath(CLIPS_DIR, tempOutputFilename);

      await renderClipWithFfmpeg(
        {
          inputPath,
          outputPath: tempOutputPath,
          srcWidth: project.width,
          srcHeight: project.height,
          hasAudio: Boolean(project.audioCodec),
          startSec: range.startSec,
          endSec: range.endSec,
          aspectRatio: clip.aspectRatio,
          reframeMode: clip.reframeMode,
          focalX: clip.focalX,
          quality: clip.quality,
          assSubtitlePath: assPath,
        },
        (pct) => {
          const mapped = Math.min(95, Math.max(20, 20 + Math.round(pct * 0.75)));
          updateClipRenderState(clip.id, { status: 'rendering', progress: mapped });
          updateJob(job.id, {
            status: 'rendering',
            progress: mapped,
            stepLabel: `Rendering "${clip.title}" (${pct}%)`,
          });
        }
      );

      // Atomic replace so previews never read a partial MP4
      fs.renameSync(tempOutputPath, finalOutputPath);

      // Generate clip thumbnail from the rendered vertical/cropped output
      const thumbFilename = `clip_${clip.id}.jpg`;
      const thumbPath = resolveSafeStoragePath(THUMBNAILS_DIR, thumbFilename);
      await generateThumbnail(finalOutputPath, thumbPath, Math.min(0.5, range.duration / 3));

      const outputSize = fs.statSync(finalOutputPath).size;

      updateClipRenderState(clip.id, {
        status: 'completed',
        progress: 100,
        errorMessage: null,
        outputFilename,
        thumbnailFilename: thumbFilename,
        outputSize,
      });

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        stepLabel: `Rendered "${clip.title}"`,
        errorMessage: null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'FFmpeg rendering failed.';
      // Clean up temporary render output if left behind
      safeUnlink(`${clip.id}.tmp.mp4`, CLIPS_DIR);

      updateClipRenderState(clip.id, {
        status: 'failed',
        progress: 0,
        errorMessage: message,
      });
      updateJob(job.id, {
        status: 'failed',
        stepLabel: `Render failed for "${clip.title}"`,
        errorMessage: message,
      });
    } finally {
      // Keep generated ASS file in subtitles dir for inspection/debugging, clean up only on clip delete
      void path;
    }
  }
}

export const jobQueue = new LocalJobQueue();
