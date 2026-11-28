import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { YoutubePreview, YtdlpStatus } from '../../shared/types';
import {
  classifyYoutubeError,
  parseYtdlpProgressLine,
} from '../../shared/youtubeDiagnostics';
import { parseYoutubeUrl } from '../../shared/youtubeUrl';
import { resolveBinary, type ResolvedBinary } from './binaryResolver';
import { resolveFfmpegLocation } from './ffmpeg';

export const WINDOWS_YTDLP_INSTALL_GUIDE = [
  'Open PowerShell or Command Prompt on Windows and run: winget install yt-dlp.yt-dlp',
  'Or install via Python pip: pip install -U yt-dlp',
  'Cutline automatically checks PATH, WinGet, Scoop, Chocolatey, Python Scripts, and python -m yt_dlp.',
  'If yt-dlp is installed in a custom folder, set YTDLP_PATH="C:\\path\\to\\yt-dlp.exe" in your .env file and restart the server.',
  'Optional: For age-restricted or bot-checked YouTube links, set YTDLP_COOKIES_FROM_BROWSER=chrome (or edge/firefox) or YTDLP_COOKIES_FILE in .env.',
];

const ALLOWED_COOKIE_BROWSERS = new Set([
  'chrome',
  'edge',
  'firefox',
  'brave',
  'opera',
  'vivaldi',
  'safari',
  'chromium',
]);

function getPositiveEnvMs(name: string, fallbackMs: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= 5_000 ? raw : fallbackMs;
}

function getMetadataTimeoutMs(): number {
  return getPositiveEnvMs('YTDLP_METADATA_TIMEOUT_MS', 60_000);
}

function getStallTimeoutMs(): number {
  return getPositiveEnvMs('YTDLP_STALL_TIMEOUT_MS', 180_000);
}

function getDownloadTimeoutMs(): number {
  return getPositiveEnvMs('YTDLP_DOWNLOAD_TIMEOUT_MS', 45 * 60_000);
}

/**
 * Builds optional, validated cookie arguments from server environment variables.
 */
function buildCookieArgs(): string[] {
  const cookiesFile = process.env.YTDLP_COOKIES_FILE?.trim();
  if (cookiesFile && fs.existsSync(cookiesFile) && fs.statSync(cookiesFile).isFile()) {
    return ['--cookies', cookiesFile];
  }

  const browser = process.env.YTDLP_COOKIES_FROM_BROWSER?.trim().toLowerCase();
  if (browser && ALLOWED_COOKIE_BROWSERS.has(browser)) {
    return ['--cookies-from-browser', browser];
  }

  return [];
}

/**
 * Builds common yt-dlp runtime arguments:
 * - Always wires Node.js as the JS runtime for YouTube player challenge solving
 * - Always passes --ffmpeg-location when FFmpeg is resolved outside PATH (common on Windows)
 */
async function buildCommonYtdlpArgs(): Promise<string[]> {
  const args: string[] = [
    '--no-playlist',
    '--no-warnings',
    '--js-runtimes',
    `node:${process.execPath}`,
  ];

  const ffmpegDir = await resolveFfmpegLocation();
  if (ffmpegDir) {
    args.push('--ffmpeg-location', ffmpegDir);
  }

  args.push(...buildCookieArgs());
  return args;
}

function terminateChildGracefully(child: ChildProcess): void {
  try {
    child.kill('SIGTERM');
  } catch {
    // ignore
  }
  const killTimer = setTimeout(() => {
    try {
      if (!child.killed) {
        child.kill('SIGKILL');
      }
    } catch {
      // ignore
    }
  }, 3000);
  killTimer.unref();
}

export async function checkYtdlpInstallation(forceRefresh = false): Promise<YtdlpStatus> {
  const resolved = await resolveBinary('yt-dlp', forceRefresh);
  if (resolved) {
    return {
      available: true,
      binaryPath: resolved.resolvedPath,
      version: resolved.version,
      source: resolved.source,
      error: null,
      windowsInstallGuide: WINDOWS_YTDLP_INSTALL_GUIDE,
    };
  }

  return {
    available: false,
    binaryPath: null,
    version: null,
    source: null,
    error:
      'yt-dlp was not found on PATH or standard Windows install locations (WinGet, Scoop, Chocolatey, Python Scripts).',
    windowsInstallGuide: WINDOWS_YTDLP_INSTALL_GUIDE,
  };
}

export async function fetchYoutubePreview(rawUrl: string): Promise<YoutubePreview> {
  const parsed = parseYoutubeUrl(rawUrl);
  if (!parsed.valid) {
    throw new Error(parsed.error);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(parsed.oEmbedUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return {
        videoId: parsed.videoId,
        canonicalUrl: parsed.canonicalUrl,
        title: data.title?.trim() || `YouTube Video (${parsed.videoId})`,
        authorName: data.author_name?.trim() || 'YouTube',
        thumbnailUrl: data.thumbnail_url || parsed.thumbnailUrl,
        durationSec: null,
      };
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error('This YouTube video is private or embedding/access is restricted.');
    }
    if (res.status === 404) {
      throw new Error('This YouTube video was not found or has been removed.');
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('private') || err.message.includes('not found'))) {
      throw err;
    }
    // Fall through to canonical validated preview on transient oEmbed timeout
  } finally {
    clearTimeout(timeout);
  }

  return {
    videoId: parsed.videoId,
    canonicalUrl: parsed.canonicalUrl,
    title: `YouTube Video (${parsed.videoId})`,
    authorName: 'YouTube',
    thumbnailUrl: parsed.thumbnailUrl,
    durationSec: null,
  };
}

export interface YtdlpVideoMetadata {
  id: string;
  title: string;
  uploader: string | null;
  durationSec: number | null;
  isLive: boolean;
  liveStatus: string | null;
  filesizeApprox: number | null;
}

/**
 * Extracts authoritative YouTube metadata with yt-dlp before downloading,
 * catching live streams, private/unavailable videos, and oversized files early.
 */
async function extractYoutubeMetadata(
  runner: ResolvedBinary,
  canonicalUrl: string,
  commonArgs: string[],
  timeoutMs: number
): Promise<YtdlpVideoMetadata> {
  return new Promise((resolve, reject) => {
    const args = [
      ...runner.prefixArgs,
      ...commonArgs,
      '--dump-single-json',
      '--no-download',
      canonicalUrl,
    ];

    const child = spawn(runner.command, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      terminateChildGracefully(child);
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      const classified = classifyYoutubeError(`Failed to start yt-dlp: ${err.message}`);
      reject(new Error(classified.userMessage));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        const classified = classifyYoutubeError(
          `Metadata extraction timed out after ${Math.round(timeoutMs / 1000)}s`
        );
        reject(new Error(classified.userMessage));
        return;
      }

      if (code !== 0 || !stdout.trim()) {
        const classified = classifyYoutubeError(stderr || `yt-dlp exited with code ${code}`);
        reject(new Error(classified.userMessage));
        return;
      }

      try {
        const raw = JSON.parse(stdout) as {
          id?: string;
          title?: string;
          uploader?: string;
          channel?: string;
          duration?: number;
          is_live?: boolean;
          live_status?: string;
          filesize_approx?: number;
          filesize?: number;
        };

        resolve({
          id: raw.id || '',
          title: raw.title?.trim() || '',
          uploader: raw.uploader?.trim() || raw.channel?.trim() || null,
          durationSec: typeof raw.duration === 'number' && Number.isFinite(raw.duration) ? raw.duration : null,
          isLive: Boolean(raw.is_live) || raw.live_status === 'is_live' || raw.live_status === 'is_upcoming',
          liveStatus: raw.live_status ?? null,
          filesizeApprox:
            typeof raw.filesize === 'number'
              ? raw.filesize
              : typeof raw.filesize_approx === 'number'
                ? raw.filesize_approx
                : null,
        });
      } catch {
        reject(new Error('Unable to parse YouTube video metadata from yt-dlp.'));
      }
    });
  });
}

function cleanupPartialDownloads(outputPath: string): void {
  const dir = path.dirname(outputPath);
  const base = path.basename(outputPath);
  try {
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    if (fs.existsSync(dir)) {
      for (const entry of fs.readdirSync(dir)) {
        if (entry.startsWith(base) && entry !== base) {
          try {
            fs.unlinkSync(path.join(dir, entry));
          } catch {
            // ignore
          }
        }
      }
    }
  } catch {
    // ignore
  }
}

async function runYtdlpDownload(
  runner: ResolvedBinary,
  canonicalUrl: string,
  outputPath: string,
  maxBytes: number,
  commonArgs: string[],
  onProgress?: (percent: number, label: string) => void
): Promise<void> {
  const stallTimeoutMs = getStallTimeoutMs();
  const totalTimeoutMs = getDownloadTimeoutMs();
  const maxMb = Math.max(10, Math.floor(maxBytes / (1024 * 1024)));

  // Strongly prefer H.264 (avc1) + AAC (mp4a) up to 1080p for instant HTML5 <video> compatibility,
  // with clean fallbacks to any MP4 or best <= 1080p format (normalized later if needed).
  const formatSelector =
    'bv*[vcodec^=avc1][height<=1080]+ba[acodec^=mp4a]/b[vcodec^=avc1][height<=1080]/bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4][height<=1080]/bv*[height<=1080]+ba/best[height<=1080]/best';

  const args = [
    ...runner.prefixArgs,
    ...commonArgs,
    '--newline',
    '--progress',
    '--progress-template',
    'download:CUTLINE_PROGRESS:%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress._speed_str)s|%(progress._eta_str)s',
    '--no-part',
    '--retries',
    '3',
    '--fragment-retries',
    '3',
    '--socket-timeout',
    '30',
    '-f',
    formatSelector,
    '--merge-output-format',
    'mp4',
    '--postprocessor-args',
    'Merger+ffmpeg_o:-movflags +faststart',
    '--max-filesize',
    `${maxMb}M`,
    '-o',
    outputPath,
    canonicalUrl,
  ];

  return new Promise((resolve, reject) => {
    const child = spawn(runner.command, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrTail = '';
    let stdoutBuffer = '';
    let lastReportedPct = 8;
    let abortReason: string | null = null;

    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    const resetStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        abortReason = `Download stalled with no progress for ${Math.round(stallTimeoutMs / 1000)}s`;
        terminateChildGracefully(child);
      }, stallTimeoutMs);
    };

    const totalTimer = setTimeout(() => {
      abortReason = `Download timed out after ${Math.round(totalTimeoutMs / 60_000)} minutes`;
      terminateChildGracefully(child);
    }, totalTimeoutMs);

    resetStallTimer();

    const processLine = (line: string) => {
      const update = parseYtdlpProgressLine(line);
      if (update && onProgress) {
        const nextPct = Math.max(lastReportedPct, update.percent);
        lastReportedPct = nextPct;
        onProgress(nextPct, update.label);
      }
    };

    const handleStreamChunk = (chunk: Buffer, isStderr: boolean) => {
      resetStallTimer();
      const text = chunk.toString();
      if (isStderr) {
        stderrTail = (stderrTail + text).slice(-4000);
      }
      stdoutBuffer += text;
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    };

    child.stdout.on('data', (chunk: Buffer) => handleStreamChunk(chunk, false));
    child.stderr.on('data', (chunk: Buffer) => handleStreamChunk(chunk, true));

    child.on('error', (err) => {
      if (stallTimer) clearTimeout(stallTimer);
      clearTimeout(totalTimer);
      cleanupPartialDownloads(outputPath);
      const classified = classifyYoutubeError(`Failed to start yt-dlp: ${err.message}`);
      reject(new Error(classified.userMessage));
    });

    child.on('close', (code) => {
      if (stallTimer) clearTimeout(stallTimer);
      clearTimeout(totalTimer);
      if (stdoutBuffer.trim()) processLine(stdoutBuffer);

      if (abortReason) {
        cleanupPartialDownloads(outputPath);
        const classified = classifyYoutubeError(abortReason);
        reject(new Error(classified.userMessage));
        return;
      }

      if (code === 0 && fs.existsSync(outputPath)) {
        const size = fs.statSync(outputPath).size;
        if (size <= 0) {
          cleanupPartialDownloads(outputPath);
          reject(new Error('Downloaded YouTube file was empty. Please retry.'));
          return;
        }
        if (size > maxBytes) {
          cleanupPartialDownloads(outputPath);
          const classified = classifyYoutubeError('File exceeds maximum allowed size');
          reject(new Error(classified.userMessage));
          return;
        }
        resolve();
        return;
      }

      cleanupPartialDownloads(outputPath);
      const classified = classifyYoutubeError(stderrTail || `yt-dlp exited with code ${code}`);
      reject(new Error(classified.userMessage));
    });
  });
}

export async function downloadYoutubeVideo(
  rawUrl: string,
  outputPath: string,
  maxBytes: number,
  onProgress?: (percent: number, label: string) => void
): Promise<{ canonicalUrl: string; videoId: string; resolvedTitle?: string }> {
  const parsed = parseYoutubeUrl(rawUrl);
  if (!parsed.valid) {
    throw new Error(parsed.error);
  }

  const runner = await resolveBinary('yt-dlp', true);
  if (!runner) {
    const classified = classifyYoutubeError('yt-dlp is not installed');
    throw new Error(classified.userMessage);
  }

  const commonArgs = await buildCommonYtdlpArgs();

  onProgress?.(4, 'Extracting YouTube video metadata with yt-dlp...');
  const meta = await extractYoutubeMetadata(
    runner,
    parsed.canonicalUrl,
    commonArgs,
    getMetadataTimeoutMs()
  );

  if (meta.isLive) {
    const classified = classifyYoutubeError('This video is currently live');
    throw new Error(classified.userMessage);
  }

  if (meta.filesizeApprox && meta.filesizeApprox > maxBytes * 1.15) {
    const classified = classifyYoutubeError('File exceeds maximum allowed size');
    throw new Error(classified.userMessage);
  }

  onProgress?.(10, 'Downloading YouTube video with yt-dlp...');
  await runYtdlpDownload(
    runner,
    parsed.canonicalUrl,
    outputPath,
    maxBytes,
    commonArgs,
    onProgress
  );

  return {
    canonicalUrl: parsed.canonicalUrl,
    videoId: parsed.videoId,
    resolvedTitle: meta.title || undefined,
  };
}
