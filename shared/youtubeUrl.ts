const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export interface ParsedYoutubeUrl {
  valid: true;
  videoId: string;
  canonicalUrl: string;
  oEmbedUrl: string;
  thumbnailUrl: string;
}

export interface InvalidYoutubeUrl {
  valid: false;
  error: string;
}

export type YoutubeUrlParseResult = ParsedYoutubeUrl | InvalidYoutubeUrl;

/**
 * Strictly validates a YouTube URL against an explicit host allowlist
 * (preventing SSRF or arbitrary URL fetching) and extracts the canonical 11-char video ID.
 */
export function parseYoutubeUrl(rawInput: string): YoutubeUrlParseResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please paste a YouTube video link.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Enter a valid YouTube link (e.g., https://www.youtube.com/watch?v=... or https://youtu.be/...).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Only http:// and https:// YouTube links are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'YouTube links must not include embedded credentials.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      valid: false,
      error: 'Only official YouTube links (youtube.com or youtu.be) are supported.',
    };
  }

  let videoId: string | null = null;
  const pathSegments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    videoId = pathSegments[0] ?? null;
  } else {
    if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v');
    } else if (
      pathSegments.length >= 2 &&
      (pathSegments[0] === 'shorts' ||
        pathSegments[0] === 'embed' ||
        pathSegments[0] === 'live' ||
        pathSegments[0] === 'v')
    ) {
      videoId = pathSegments[1];
    }
  }

  if (!videoId || !VIDEO_ID_REGEX.test(videoId)) {
    return {
      valid: false,
      error: 'Could not find a valid 11-character YouTube video ID in that link.',
    };
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  return {
    valid: true,
    videoId,
    canonicalUrl,
    oEmbedUrl: `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}
