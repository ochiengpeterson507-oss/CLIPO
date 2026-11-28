export interface YtdlpProgressUpdate {
  percent: number;
  label: string;
}

export interface ClassifiedYoutubeError {
  code:
    | 'YTDLP_MISSING'
    | 'FFMPEG_MISSING'
    | 'BOT_CHECK'
    | 'PRIVATE_VIDEO'
    | 'UNAVAILABLE'
    | 'AGE_RESTRICTED'
    | 'MEMBERS_ONLY'
    | 'LIVE_STREAM'
    | 'GEO_BLOCKED'
    | 'RATE_LIMITED'
    | 'NETWORK_ERROR'
    | 'TIMEOUT'
    | 'FILE_TOO_LARGE'
    | 'INVALID_URL'
    | 'EXTRACTION_FAILED';
  userMessage: string;
}

const ANSI_PATTERN = /\u001b\[[0-9;]*[a-zA-Z]/g;

/**
 * Removes ANSI escape sequences, Python/JS stack trace frames, and internal filesystem paths
 * so raw runtime internals are never exposed to the UI.
 */
export function sanitizeErrorMessage(raw: string, fallback = 'An unexpected processing error occurred.'): string {
  if (!raw || typeof raw !== 'string') return fallback;

  const stripped = raw
    .replace(ANSI_PATTERN, '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (/^Traceback \(most recent call last\):/i.test(line)) return false;
      if (/^File ".*", line \d+/i.test(line)) return false;
      if (/^at\s+.+\(.+:\d+:\d+\)$/.test(line)) return false;
      if (/^at\s+\S+:\d+:\d+$/.test(line)) return false;
      return true;
    });

  // Prefer the last explicit ERROR: line from yt-dlp/ffmpeg if present, otherwise first clean line
  const explicitError = [...stripped]
    .reverse()
    .find((line) => /^ERROR:/i.test(line));

  let candidate = explicitError
    ? explicitError.replace(/^ERROR:\s*(\[[^\]]+\]\s*([a-zA-Z0-9_-]{11}:\s*)?)?/i, '')
    : stripped[0] || fallback;

  // Strip local absolute paths (Windows C:\... or Unix /app/..., /usr/..., /home/...)
  candidate = candidate
    .replace(/[A-Za-z]:\\[^\s"']+/g, '[local-path]')
    .replace(/\/(?:app|home|Users|usr|var|tmp|opt)\/[^\s"']+/g, '[local-path]')
    .replace(/\s+/g, ' ')
    .trim();

  if (!candidate) return fallback;
  return candidate.length > 340 ? `${candidate.slice(0, 337)}...` : candidate;
}

/**
 * Classifies raw yt-dlp, FFmpeg, or network errors into clear, actionable diagnostics
 * without leaking internal stack traces.
 */
export function classifyYoutubeError(raw: string): ClassifiedYoutubeError {
  const text = (raw || '').replace(ANSI_PATTERN, '');
  const lower = text.toLowerCase();

  if (
    lower.includes('yt-dlp is not installed') ||
    lower.includes('enoent') && lower.includes('yt-dlp') ||
    lower.includes('failed to start yt-dlp')
  ) {
    return {
      code: 'YTDLP_MISSING',
      userMessage:
        'yt-dlp is not installed or not found on PATH. On Windows, run "winget install yt-dlp.yt-dlp" (or set YTDLP_PATH in .env) and restart the server.',
    };
  }

  if (
    lower.includes('ffmpeg is not installed') ||
    lower.includes('ffmpeg/ffprobe is required') ||
    lower.includes('ffmpeg not found')
  ) {
    return {
      code: 'FFMPEG_MISSING',
      userMessage:
        'FFmpeg and FFprobe are required to merge and inspect downloaded YouTube videos. On Windows, run "winget install Gyan.FFmpeg" and restart the server.',
    };
  }

  if (
    lower.includes('sign in to confirm you') ||
    lower.includes('not a bot') ||
    lower.includes('bot_check')
  ) {
    return {
      code: 'BOT_CHECK',
      userMessage:
        'YouTube requested sign-in verification to confirm you are not a bot (common on cloud/VPN IPs). Run Cutline locally on your Windows PC, or set YTDLP_COOKIES_FROM_BROWSER=chrome (or edge/firefox) or YTDLP_COOKIES_FILE in .env and retry.',
    };
  }

  if (
    lower.includes('private video') ||
    lower.includes('this video is private')
  ) {
    return {
      code: 'PRIVATE_VIDEO',
      userMessage:
        'This YouTube video is private and cannot be downloaded without authorized account cookies.',
    };
  }

  if (
    lower.includes('members-only') ||
    lower.includes('members on level') ||
    lower.includes('join this channel to get access')
  ) {
    return {
      code: 'MEMBERS_ONLY',
      userMessage:
        'This video is restricted to channel members. Configure YTDLP_COOKIES_FROM_BROWSER in .env if your signed-in browser has access.',
    };
  }

  if (
    lower.includes('sign in to confirm your age') ||
    lower.includes('age-restricted') ||
    lower.includes('age restricted')
  ) {
    return {
      code: 'AGE_RESTRICTED',
      userMessage:
        'This YouTube video is age-restricted and requires signed-in browser cookies (set YTDLP_COOKIES_FROM_BROWSER=chrome or edge in .env).',
    };
  }

  if (
    lower.includes('is currently live') ||
    lower.includes('live stream') ||
    lower.includes('live event will begin') ||
    lower.includes('premieres in') ||
    lower.includes('upcoming')
  ) {
    return {
      code: 'LIVE_STREAM',
      userMessage:
        'Active YouTube live streams and upcoming premieres cannot be clipped until the broadcast ends and the replay is published.',
    };
  }

  if (
    lower.includes('not made this video available in your country') ||
    lower.includes('geo-restricted') ||
    lower.includes('blocked it in your country')
  ) {
    return {
      code: 'GEO_BLOCKED',
      userMessage:
        'This YouTube video is region-restricted and unavailable from your current network location.',
    };
  }

  if (
    lower.includes('video unavailable') ||
    lower.includes('has been removed') ||
    lower.includes('account associated with this video has been terminated') ||
    lower.includes('copyright claim') ||
    lower.includes('incomplete youtube id') ||
    lower.includes('no longer available')
  ) {
    return {
      code: 'UNAVAILABLE',
      userMessage:
        'This YouTube video is unavailable, deleted, or blocked by a copyright claim. Verify the URL opens in your browser.',
    };
  }

  if (
    lower.includes('exceeds maximum allowed size') ||
    lower.includes('file is larger than max-filesize') ||
    lower.includes('max-filesize')
  ) {
    return {
      code: 'FILE_TOO_LARGE',
      userMessage:
        'This YouTube video exceeds the configured maximum file size limit (MAX_UPLOAD_MB in .env). Increase MAX_UPLOAD_MB or pick a shorter video.',
    };
  }

  if (
    lower.includes('http error 429') ||
    lower.includes('too many requests') ||
    lower.includes('rate_limited')
  ) {
    return {
      code: 'RATE_LIMITED',
      userMessage:
        'YouTube temporarily rate-limited download requests from this IP (HTTP 429). Wait a few minutes and try again.',
    };
  }

  if (
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('stalled')
  ) {
    return {
      code: 'TIMEOUT',
      userMessage:
        'YouTube download or metadata extraction timed out. Check your internet connection and retry (for very long videos you can raise YTDLP_DOWNLOAD_TIMEOUT_MS in .env).',
    };
  }

  if (
    lower.includes('unable to download webpage') ||
    lower.includes('name or service not known') ||
    lower.includes('getaddrinfo') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('network is unreachable') ||
    lower.includes('ssl') ||
    lower.includes('socket')
  ) {
    return {
      code: 'NETWORK_ERROR',
      userMessage:
        'Network error while connecting to YouTube. Verify internet connectivity, proxy/firewall settings, and try again.',
    };
  }

  if (
    lower.includes('only official youtube links') ||
    lower.includes('unsupported url')
  ) {
    return {
      code: 'INVALID_URL',
      userMessage:
        'Unsupported URL. Paste a valid YouTube link such as https://www.youtube.com/watch?v=... or https://youtu.be/...',
    };
  }

  const clean = sanitizeErrorMessage(
    text,
    'Unable to extract or download this YouTube video with yt-dlp.'
  );
  return {
    code: 'EXTRACTION_FAILED',
    userMessage: `YouTube download failed: ${clean}`,
  };
}

/**
 * Parses yt-dlp progress lines from either our structured progress template
 * ("CUTLINE_PROGRESS:42.5%|1048576|2097152|NA|2.50MiB/s|00:12")
 * or standard yt-dlp output ("[download] 42.5% ...", "[Merger] ...").
 */
export function parseYtdlpProgressLine(rawLine: string): YtdlpProgressUpdate | null {
  const line = rawLine.replace(ANSI_PATTERN, '').trim();
  if (!line) return null;

  if (line.startsWith('CUTLINE_PROGRESS:')) {
    const payload = line.slice('CUTLINE_PROGRESS:'.length);
    const [pctRaw, dlRaw, totalRaw, estRaw, speedRaw, etaRaw] = payload.split('|');

    let ratio: number | null = null;
    const pctMatch = pctRaw?.match(/(\d+(?:\.\d+)?)/);
    if (pctMatch) {
      ratio = Math.max(0, Math.min(100, Number(pctMatch[1]))) / 100;
    } else {
      const dl = Number(dlRaw);
      const total = Number(totalRaw) || Number(estRaw);
      if (Number.isFinite(dl) && Number.isFinite(total) && total > 0) {
        ratio = Math.max(0, Math.min(1, dl / total));
      }
    }

    if (ratio !== null) {
      const displayPct = Math.round(ratio * 100);
      // Map download progress cleanly across 10% -> 82% of overall ingestion job
      const mappedPct = Math.min(82, Math.max(10, 10 + Math.round(ratio * 72)));
      const speedClean = speedRaw && speedRaw !== 'NA' && speedRaw !== 'Unknown B/s' ? speedRaw.trim() : '';
      const etaClean = etaRaw && etaRaw !== 'NA' && etaRaw !== 'Unknown' ? etaRaw.trim() : '';
      const extras = [speedClean, etaClean ? `ETA ${etaClean}` : ''].filter(Boolean).join(' · ');
      return {
        percent: mappedPct,
        label: extras
          ? `Downloading YouTube video (${displayPct}% · ${extras})`
          : `Downloading YouTube video (${displayPct}%)`,
      };
    }
    return null;
  }

  const downloadMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
  if (downloadMatch) {
    const rawPct = Math.max(0, Math.min(100, Number(downloadMatch[1])));
    const mappedPct = Math.min(82, Math.max(10, 10 + Math.round((rawPct / 100) * 72)));
    return {
      percent: mappedPct,
      label: `Downloading YouTube video (${Math.round(rawPct)}%)`,
    };
  }

  if (line.includes('[Merger]') || line.includes('Merging formats into')) {
    return {
      percent: 85,
      label: 'Merging video and audio tracks into MP4...',
    };
  }

  if (line.includes('[Fixup') || line.includes('[VideoRemuxer]')) {
    return {
      percent: 87,
      label: 'Optimizing MP4 container for smooth playback...',
    };
  }

  return null;
}

/**
 * Checks whether a downloaded MP4's codecs are natively playable across Chrome, Edge,
 * Firefox, and Safari HTML5 <video> elements without stuttering or black frames.
 */
export function isBrowserSafeVideoCodec(
  videoCodec: string | null | undefined,
  audioCodec: string | null | undefined
): boolean {
  const v = (videoCodec || '').toLowerCase();
  const a = (audioCodec || '').toLowerCase();

  const videoOk = v === 'h264' || v === 'avc1';
  const audioOk = !a || a === 'aac' || a === 'mp3' || a === 'mp4a';
  return videoOk && audioOk;
}
