import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import type {
  AspectRatio,
  FfmpegStatus,
  OutputQuality,
  ReframeMode,
  VideoMetadata,
} from '../../shared/types';
import { computeCropGeometry, getTargetDimensions } from '../../shared/clipValidation';
import { sanitizeErrorMessage } from '../../shared/youtubeDiagnostics';
import { resolveBinary } from './binaryResolver';

export const WINDOWS_FFMPEG_INSTALL_GUIDE = [
  'Open PowerShell or Command Prompt on Windows and run: winget install Gyan.FFmpeg',
  'Or install via Chocolatey: choco install ffmpeg',
  'Restart your terminal so ffmpeg and ffprobe are available on your system PATH (Cutline also auto-detects WinGet, Scoop, Chocolatey, and C:\\ffmpeg\\bin).',
  'Verify installation by running: ffmpeg -version && ffprobe -version',
  'Alternatively, set FFMPEG_PATH and FFPROBE_PATH in your .env file to point directly to ffmpeg.exe and ffprobe.exe.',
];

async function getFfmpegCommand(): Promise<string> {
  const resolved = await resolveBinary('ffmpeg');
  if (!resolved) {
    throw new Error('FFmpeg is not installed or not accessible on this machine.');
  }
  return resolved.command;
}

async function getFfprobeCommand(): Promise<string> {
  const resolved = await resolveBinary('ffprobe');
  if (!resolved) {
    throw new Error('FFprobe is not installed or not accessible on this machine.');
  }
  return resolved.command;
}

/**
 * Returns the directory containing ffmpeg when resolved from an explicit or Windows-discovered path,
 * so yt-dlp can be passed `--ffmpeg-location` reliably even when FFmpeg is not yet on PATH.
 */
export async function resolveFfmpegLocation(): Promise<string | null> {
  const resolved = await resolveBinary('ffmpeg');
  if (!resolved) return null;
  if (path.isAbsolute(resolved.command)) {
    return path.dirname(resolved.command);
  }
  return null;
}

function execBinary(
  bin: string,
  args: string[],
  timeoutMs = 15000
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      reject(new Error(`Timed out running ${path.basename(bin)}`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code: code ?? -1 });
    });
  });
}

export async function checkFfmpegInstallation(forceRefresh = false): Promise<FfmpegStatus> {
  try {
    const [ffmpegBin, ffprobeBin] = await Promise.all([
      resolveBinary('ffmpeg', forceRefresh),
      resolveBinary('ffprobe', forceRefresh),
    ]);

    if (!ffmpegBin || !ffprobeBin) {
      const missing: string[] = [];
      if (!ffmpegBin) missing.push('FFmpeg');
      if (!ffprobeBin) missing.push('FFprobe');
      return {
        available: false,
        ffmpegPath: ffmpegBin?.resolvedPath ?? null,
        ffprobePath: ffprobeBin?.resolvedPath ?? null,
        ffmpegVersion: ffmpegBin?.version ?? null,
        ffprobeVersion: ffprobeBin?.version ?? null,
        hasLibass: false,
        error: `${missing.join(' and ')} not found on PATH or standard install folders. Install via "winget install Gyan.FFmpeg" on Windows.`,
        windowsInstallGuide: WINDOWS_FFMPEG_INSTALL_GUIDE,
      };
    }

    let hasLibass = false;
    try {
      const filtersRes = await execBinary(ffmpegBin.command, ['-hide_banner', '-filters']);
      hasLibass = /\s+ass\s+V->V/.test(filtersRes.stdout);
    } catch {
      hasLibass = false;
    }

    return {
      available: true,
      ffmpegPath: ffmpegBin.resolvedPath,
      ffprobePath: ffprobeBin.resolvedPath,
      ffmpegVersion: ffmpegBin.version,
      ffprobeVersion: ffprobeBin.version,
      hasLibass,
      error: null,
      windowsInstallGuide: WINDOWS_FFMPEG_INSTALL_GUIDE,
    };
  } catch (err) {
    const message = err instanceof Error ? sanitizeErrorMessage(err.message) : 'FFmpeg not found.';
    return {
      available: false,
      ffmpegPath: null,
      ffprobePath: null,
      ffmpegVersion: null,
      ffprobeVersion: null,
      hasLibass: false,
      error: `FFmpeg/FFprobe not detected: ${message}`,
      windowsInstallGuide: WINDOWS_FFMPEG_INSTALL_GUIDE,
    };
  }
}

function parseFrameRate(raw: string | undefined): number {
  if (!raw) return 0;
  if (raw.includes('/')) {
    const [num, den] = raw.split('/').map(Number);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
    return 0;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export async function probeVideo(filePath: string): Promise<VideoMetadata> {
  const ffprobeBin = await getFfprobeCommand();
  const res = await execBinary(
    ffprobeBin,
    [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    30000
  );

  if (res.code !== 0) {
    throw new Error(
      `FFprobe failed to inspect video: ${sanitizeErrorMessage(res.stderr, 'Invalid media file.')}`
    );
  }

  const parsed = JSON.parse(res.stdout) as {
    format?: { duration?: string; bit_rate?: string; size?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      duration?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error('Video file does not contain a valid video stream.');
  }

  const duration = Number(parsed.format?.duration ?? videoStream.duration ?? 0);
  const fps =
    parseFrameRate(videoStream.avg_frame_rate) || parseFrameRate(videoStream.r_frame_rate) || 30;
  const bitrate = Number(parsed.format?.bit_rate ?? 0);
  const fileSize = Number(parsed.format?.size ?? fs.statSync(filePath).size);

  return {
    duration: Number.isFinite(duration) ? Math.round(duration * 100) / 100 : 0,
    width: videoStream.width,
    height: videoStream.height,
    fps,
    videoCodec: videoStream.codec_name ?? 'unknown',
    audioCodec: audioStream?.codec_name ?? null,
    bitrate: Number.isFinite(bitrate) ? bitrate : 0,
    fileSize: Number.isFinite(fileSize) ? fileSize : 0,
  };
}

export async function generateThumbnail(
  videoPath: string,
  outputPath: string,
  timestampSec = 0.5
): Promise<void> {
  const ffmpegBin = await getFfmpegCommand();
  const seek = Math.max(0, Number.isFinite(timestampSec) ? timestampSec : 0);
  const res = await execBinary(
    ffmpegBin,
    [
      '-y',
      '-ss',
      seek.toFixed(2),
      '-i',
      videoPath,
      '-vframes',
      '1',
      '-vf',
      "scale='min(640,iw)':-2",
      '-q:v',
      '4',
      outputPath,
    ],
    30000
  );

  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    // Fallback to frame 0 if seek timestamp exceeded video length
    const fallback = await execBinary(
      ffmpegBin,
      [
        '-y',
        '-i',
        videoPath,
        '-vframes',
        '1',
        '-vf',
        "scale='min(640,iw)':-2",
        '-q:v',
        '4',
        outputPath,
      ],
      30000
    );
    if (fallback.code !== 0) {
      throw new Error(
        `Thumbnail generation failed: ${sanitizeErrorMessage(fallback.stderr, 'Unable to capture frame.')}`
      );
    }
  }
}

/**
 * Escapes an ASS subtitle file path for FFmpeg's libass filter syntax,
 * including Windows drive letters (C:), spaces, single quotes, and square brackets.
 */
export function escapeFfmpegFilterPath(filePath: string): string {
  const normalized = /^[A-Za-z]:[\\/]/.test(filePath)
    ? filePath.replace(/\\/g, '/')
    : path.resolve(filePath).replace(/\\/g, '/');
  return normalized
    .replace(/:/g, '\\:')
    .replace(/'/g, "'\\''")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function getCrfForQuality(quality: OutputQuality): string {
  switch (quality) {
    case 'high':
      return '18';
    case 'fast':
      return '26';
    case 'balanced':
    default:
      return '22';
  }
}

function getPresetForQuality(quality: OutputQuality): string {
  switch (quality) {
    case 'high':
      return 'slow';
    case 'fast':
      return 'veryfast';
    case 'balanced':
    default:
      return 'medium';
  }
}

function parseFfmpegTimeSeconds(stderrLine: string): number | null {
  const match = stderrLine.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
  if (!match) return null;
  const hrs = Number(match[1]);
  const mins = Number(match[2]);
  const secs = Number(match[3]);
  if (!Number.isFinite(hrs) || !Number.isFinite(mins) || !Number.isFinite(secs)) return null;
  return hrs * 3600 + mins * 60 + secs;
}

/**
 * Transcodes a downloaded video that uses non-universal codecs (e.g. AV1/VP9/Opus)
 * into browser-safe H.264 + AAC MP4 with +faststart so HTML5 <video> playback and seeking always work.
 */
export async function normalizeVideoForPlayback(
  inputPath: string,
  outputPath: string,
  durationSec: number,
  hasAudio: boolean,
  onProgress?: (percent: number) => void
): Promise<void> {
  const ffmpegBin = await getFfmpegCommand();
  const safeDuration = Math.max(1, durationSec || 1);

  return new Promise((resolve, reject) => {
    const args: string[] = [
      '-y',
      '-i',
      inputPath,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
    ];

    if (hasAudio) {
      args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    } else {
      args.push('-an');
    }
    args.push(outputPath);

    const child = spawn(ffmpegBin, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderrTail = '';

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderrTail = (stderrTail + text).slice(-2000);
      const elapsed = parseFfmpegTimeSeconds(text);
      if (elapsed !== null && onProgress) {
        const pct = Math.min(99, Math.max(1, Math.round((elapsed / safeDuration) * 100)));
        onProgress(pct);
      }
    });

    child.on('error', (err) => {
      reject(new Error(`Failed to start FFmpeg for playback normalization: ${sanitizeErrorMessage(err.message)}`));
    });

    child.on('close', (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        onProgress?.(100);
        resolve();
      } else {
        reject(
          new Error(
            `FFmpeg playback normalization failed: ${sanitizeErrorMessage(stderrTail, 'Encoding error.')}`
          )
        );
      }
    });
  });
}

export interface RenderClipOptions {
  inputPath: string;
  outputPath: string;
  srcWidth: number;
  srcHeight: number;
  hasAudio: boolean;
  startSec: number;
  endSec: number;
  aspectRatio: AspectRatio;
  reframeMode: ReframeMode;
  focalX: number;
  quality: OutputQuality;
  assSubtitlePath?: string | null;
}

export async function renderClipWithFfmpeg(
  options: RenderClipOptions,
  onProgress?: (percent: number) => void
): Promise<void> {
  const ffmpegBin = await getFfmpegCommand();

  return new Promise((resolve, reject) => {
    const clipDuration = Math.max(0.5, options.endSec - options.startSec);
    const { width: outW, height: outH } = getTargetDimensions(options.aspectRatio);
    const subFilter = options.assSubtitlePath
      ? `,ass='${escapeFfmpegFilterPath(options.assSubtitlePath)}'`
      : '';

    const args: string[] = [
      '-y',
      '-ss',
      options.startSec.toFixed(3),
      '-i',
      options.inputPath,
      '-t',
      clipDuration.toFixed(3),
    ];

    let usesFilterComplex = false;

    if (options.aspectRatio === '9:16' && options.reframeMode === 'split_screen') {
      const halfOutH = Math.floor(outH / 2);
      const halfSrcW = Math.floor(options.srcWidth / 2);
      const splitGraph = [
        `[0:v]crop=${halfSrcW}:${options.srcHeight}:0:0,scale=${outW}:${halfOutH}:force_original_aspect_ratio=increase,crop=${outW}:${halfOutH}[top]`,
        `[0:v]crop=${halfSrcW}:${options.srcHeight}:${halfSrcW}:0,scale=${outW}:${halfOutH}:force_original_aspect_ratio=increase,crop=${outW}:${halfOutH}[bot]`,
        `[top][bot]vstack=inputs=2,setsar=1${subFilter}[vout]`,
      ].join(';');
      args.push('-filter_complex', splitGraph, '-map', '[vout]');
      usesFilterComplex = true;
    } else if (options.reframeMode === 'fit_blur') {
      const blurGraph = [
        `[0:v]scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},boxblur=20:5[bg]`,
        `[0:v]scale=${outW}:${outH}:force_original_aspect_ratio=decrease[fg]`,
        `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1${subFilter}[vout]`,
      ].join(';');
      args.push('-filter_complex', blurGraph, '-map', '[vout]');
      usesFilterComplex = true;
    } else {
      const focal = options.reframeMode === 'center_crop' ? 0.5 : options.focalX;
      const geom = computeCropGeometry(
        options.srcWidth,
        options.srcHeight,
        options.aspectRatio,
        focal
      );
      const vf = `crop=${geom.cropWidth}:${geom.cropHeight}:${geom.cropX}:${geom.cropY},scale=${geom.outWidth}:${geom.outHeight},setsar=1${subFilter}`;
      args.push('-vf', vf);
    }

    if (usesFilterComplex && options.hasAudio) {
      args.push('-map', '0:a?');
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      getPresetForQuality(options.quality),
      '-crf',
      getCrfForQuality(options.quality),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart'
    );

    if (options.hasAudio) {
      args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    } else {
      args.push('-an');
    }

    args.push(options.outputPath);

    const child = spawn(ffmpegBin, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderrTail = '';

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderrTail = (stderrTail + text).slice(-2500);
      const elapsed = parseFfmpegTimeSeconds(text);
      if (elapsed !== null && onProgress) {
        const pct = Math.min(99, Math.max(1, Math.round((elapsed / clipDuration) * 100)));
        onProgress(pct);
      }
    });

    child.on('error', (err) => {
      reject(new Error(`Failed to start FFmpeg: ${sanitizeErrorMessage(err.message)}`));
    });

    child.on('close', (code) => {
      if (code === 0 && fs.existsSync(options.outputPath)) {
        onProgress?.(100);
        resolve();
      } else {
        reject(
          new Error(
            `FFmpeg render failed (exit ${code}): ${sanitizeErrorMessage(stderrTail, 'Encoding error.')}`
          )
        );
      }
    });
  });
}
