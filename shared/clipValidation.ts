import type {
  AspectRatio,
  CaptionPresetId,
  CaptionStyleConfig,
  ReframeMode,
  TranscriptSegment,
  TranscriptWord,
} from './types';

export const AVAILABLE_CAPTION_FONTS = [
  'Liberation Sans',
  'DejaVu Sans',
  'JetBrains Mono',
  'Liberation Serif',
] as const;

export const DEFAULT_CAPTION_PRESETS: Record<CaptionPresetId, CaptionStyleConfig> = {
  clean: {
    preset: 'clean',
    fontFamily: 'Liberation Sans',
    fontSize: 54,
    textColor: '#FFFFFF',
    highlightColor: '#F59E0B',
    position: 'bottom',
    backgroundStyle: 'outline',
    outlineWidth: 3,
    bold: false,
    uppercase: false,
    maxWordsPerLine: 6,
  },
  bold_highlight: {
    preset: 'bold_highlight',
    fontFamily: 'Liberation Sans',
    fontSize: 64,
    textColor: '#FFFFFF',
    highlightColor: '#F59E0B',
    position: 'bottom',
    backgroundStyle: 'outline',
    outlineWidth: 4,
    bold: true,
    uppercase: false,
    maxWordsPerLine: 4,
  },
  viral_large: {
    preset: 'viral_large',
    fontFamily: 'DejaVu Sans',
    fontSize: 78,
    textColor: '#FFFFFF',
    highlightColor: '#FACC15',
    position: 'middle',
    backgroundStyle: 'outline',
    outlineWidth: 5,
    bold: true,
    uppercase: true,
    maxWordsPerLine: 3,
  },
  minimal_pro: {
    preset: 'minimal_pro',
    fontFamily: 'Liberation Sans',
    fontSize: 44,
    textColor: '#F8FAFC',
    highlightColor: '#38BDF8',
    position: 'bottom',
    backgroundStyle: 'box',
    outlineWidth: 2,
    bold: false,
    uppercase: false,
    maxWordsPerLine: 7,
  },
  custom: {
    preset: 'custom',
    fontFamily: 'Liberation Sans',
    fontSize: 58,
    textColor: '#FFFFFF',
    highlightColor: '#F59E0B',
    position: 'bottom',
    backgroundStyle: 'outline',
    outlineWidth: 3,
    bold: true,
    uppercase: false,
    maxWordsPerLine: 5,
  },
};

export function resolveCaptionConfig(
  preset: CaptionPresetId,
  overrides?: Partial<CaptionStyleConfig> | null
): CaptionStyleConfig {
  const base = DEFAULT_CAPTION_PRESETS[preset] ?? DEFAULT_CAPTION_PRESETS.bold_highlight;
  return {
    ...base,
    ...(overrides ?? {}),
    preset,
  };
}

export function formatTimecode(seconds: number, includeTenths = false): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const totalSeconds = Math.floor(safe);
  const tenths = Math.floor((safe - totalSeconds) * 10);
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  const base =
    hrs > 0
      ? `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return includeTenths ? `${base}.${tenths}` : base;
}

export function parseTimecode(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number(trimmed);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const parts = trimmed.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;

  if (nums.length === 2) {
    const [mins, secs] = nums;
    if (secs >= 60) return null;
    return mins * 60 + secs;
  }

  const [hrs, mins, secs] = nums;
  if (mins >= 60 || secs >= 60) return null;
  return hrs * 3600 + mins * 60 + secs;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export interface ClipRangeValidation {
  valid: boolean;
  error?: string;
  startSec: number;
  endSec: number;
  duration: number;
}

export function validateClipRange(
  rawStart: number,
  rawEnd: number,
  videoDuration: number,
  minDurationSec = 1
): ClipRangeValidation {
  if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) {
    return {
      valid: false,
      error: 'Start and end timestamps must be valid numbers.',
      startSec: 0,
      endSec: 0,
      duration: 0,
    };
  }

  if (!Number.isFinite(videoDuration) || videoDuration <= 0) {
    return {
      valid: false,
      error: 'Video duration is unknown or zero.',
      startSec: 0,
      endSec: 0,
      duration: 0,
    };
  }

  const startSec = Math.max(0, Math.round(rawStart * 100) / 100);
  const endSec = Math.min(videoDuration, Math.round(rawEnd * 100) / 100);
  const duration = Math.round((endSec - startSec) * 100) / 100;

  if (startSec >= videoDuration) {
    return {
      valid: false,
      error: 'Start time must be earlier than the video duration.',
      startSec,
      endSec,
      duration: 0,
    };
  }

  if (endSec <= startSec) {
    return {
      valid: false,
      error: 'End time must be greater than start time.',
      startSec,
      endSec,
      duration: 0,
    };
  }

  const effectiveMin = Math.min(minDurationSec, videoDuration);
  if (duration < effectiveMin) {
    return {
      valid: false,
      error: `Clip must be at least ${effectiveMin} second(s) long.`,
      startSec,
      endSec,
      duration,
    };
  }

  return {
    valid: true,
    startSec,
    endSec,
    duration,
  };
}

export interface RawAiClipCandidate {
  title?: unknown;
  hook?: unknown;
  startSec?: unknown;
  endSec?: unknown;
  transcript?: unknown;
  description?: unknown;
  reason?: unknown;
  engagementScore?: unknown;
  category?: unknown;
  openingText?: unknown;
  speakerPosition?: unknown;
}

export interface NormalizedAiClip {
  title: string;
  hook: string;
  startSec: number;
  endSec: number;
  duration: number;
  transcriptText: string;
  description: string;
  reason: string;
  engagementScore: number;
  category: string;
  openingText: string;
  focalX: number;
  reframeMode: ReframeMode;
}

export function speakerPositionToReframe(position: unknown): {
  focalX: number;
  reframeMode: ReframeMode;
} {
  const val = typeof position === 'string' ? position.toLowerCase().trim() : '';
  if (val === 'left') return { focalX: 0.28, reframeMode: 'smart_crop' };
  if (val === 'right') return { focalX: 0.72, reframeMode: 'smart_crop' };
  if (val === 'split' || val === 'two_speakers') {
    return { focalX: 0.5, reframeMode: 'split_screen' };
  }
  return { focalX: 0.5, reframeMode: 'smart_crop' };
}

export function intervalOverlapRatio(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): number {
  const overlap = Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
  const minDur = Math.min(aEnd - aStart, bEnd - bStart);
  if (minDur <= 0) return 0;
  return overlap / minDur;
}

export function validateAndNormalizeAiClips(
  candidates: RawAiClipCandidate[],
  videoDuration: number
): NormalizedAiClip[] {
  if (!Array.isArray(candidates) || !Number.isFinite(videoDuration) || videoDuration <= 0) {
    return [];
  }

  const minClipSec = Math.min(3, Math.max(1, videoDuration * 0.5));
  const normalized: NormalizedAiClip[] = [];

  for (const item of candidates) {
    if (!item || typeof item !== 'object') continue;
    const rawStart = Number(item.startSec);
    const rawEnd = Number(item.endSec);
    const range = validateClipRange(rawStart, rawEnd, videoDuration, minClipSec);
    if (!range.valid) continue;

    const rawScore = Number(item.engagementScore);
    const engagementScore = Number.isFinite(rawScore)
      ? Math.max(1, Math.min(100, Math.round(rawScore)))
      : 70;

    const title =
      typeof item.title === 'string' && item.title.trim()
        ? item.title.trim().slice(0, 120)
        : `Highlight ${formatTimecode(range.startSec)}`;
    const hook =
      typeof item.hook === 'string' && item.hook.trim()
        ? item.hook.trim().slice(0, 180)
        : title;
    const description =
      typeof item.description === 'string' && item.description.trim()
        ? item.description.trim().slice(0, 500)
        : 'Key moment selected from the video.';
    const reason =
      typeof item.reason === 'string' && item.reason.trim()
        ? item.reason.trim().slice(0, 350)
        : 'Strong standalone point with clear delivery.';
    const category =
      typeof item.category === 'string' && item.category.trim()
        ? item.category.trim().slice(0, 50)
        : 'Highlight';
    const openingText =
      typeof item.openingText === 'string' && item.openingText.trim()
        ? item.openingText.trim().slice(0, 120)
        : hook;
    const transcriptText =
      typeof item.transcript === 'string' ? item.transcript.trim() : '';

    const { focalX, reframeMode } = speakerPositionToReframe(item.speakerPosition);

    normalized.push({
      title,
      hook,
      startSec: range.startSec,
      endSec: range.endSec,
      duration: range.duration,
      transcriptText,
      description,
      reason,
      engagementScore,
      category,
      openingText,
      focalX,
      reframeMode,
    });
  }

  // Sort highest engagement score first, then deduplicate overlapping moments (>70% overlap)
  normalized.sort((a, b) => b.engagementScore - a.engagementScore);
  const deduped: NormalizedAiClip[] = [];

  for (const clip of normalized) {
    const isDuplicate = deduped.some(
      (existing) =>
        intervalOverlapRatio(existing.startSec, existing.endSec, clip.startSec, clip.endSec) > 0.7
    );
    if (!isDuplicate) {
      deduped.push(clip);
    }
  }

  return deduped;
}

export function synthesizeWordsForSegment(segment: TranscriptSegment): TranscriptWord[] {
  if (segment.words && segment.words.length > 0) {
    return segment.words;
  }
  const tokens = segment.text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const totalDur = Math.max(0.2, segment.endSec - segment.startSec);
  const totalChars = tokens.reduce((sum, t) => sum + Math.max(1, t.length), 0);
  let cursor = segment.startSec;

  return tokens.map((word, idx) => {
    const weight = Math.max(1, word.length) / totalChars;
    const wordDur = idx === tokens.length - 1 ? Math.max(0.05, segment.endSec - cursor) : totalDur * weight;
    const startSec = Math.round(cursor * 1000) / 1000;
    const endSec = Math.round(Math.min(segment.endSec, cursor + wordDur) * 1000) / 1000;
    cursor = endSec;
    return { word, startSec, endSec };
  });
}

export function extractClipTranscript(
  segments: TranscriptSegment[],
  clipStartSec: number,
  clipEndSec: number
): TranscriptSegment[] {
  if (!Array.isArray(segments) || segments.length === 0) return [];
  const result: TranscriptSegment[] = [];

  for (const seg of segments) {
    if (seg.endSec <= clipStartSec || seg.startSec >= clipEndSec) continue;
    const relStart = Math.max(0, Math.round((seg.startSec - clipStartSec) * 1000) / 1000);
    const relEnd = Math.min(
      Math.round((clipEndSec - clipStartSec) * 1000) / 1000,
      Math.round((seg.endSec - clipStartSec) * 1000) / 1000
    );
    if (relEnd <= relStart + 0.05) continue;

    const adjustedSeg: TranscriptSegment = {
      id: seg.id,
      startSec: relStart,
      endSec: relEnd,
      text: seg.text.trim(),
      speaker: seg.speaker,
    };

    if (seg.words && seg.words.length > 0) {
      adjustedSeg.words = seg.words
        .filter((w) => w.endSec > clipStartSec && w.startSec < clipEndSec)
        .map((w) => ({
          word: w.word,
          startSec: Math.max(0, Math.round((w.startSec - clipStartSec) * 1000) / 1000),
          endSec: Math.min(
            relEnd,
            Math.round((w.endSec - clipStartSec) * 1000) / 1000
          ),
        }))
        .filter((w) => w.endSec > w.startSec);
    }

    result.push(adjustedSeg);
  }

  return result;
}

export interface CropGeometry {
  outWidth: number;
  outHeight: number;
  cropWidth: number;
  cropHeight: number;
  cropX: number;
  cropY: number;
}

export function getTargetDimensions(aspectRatio: AspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1920, height: 1080 };
  }
}

export function computeCropGeometry(
  srcWidth: number,
  srcHeight: number,
  aspectRatio: AspectRatio,
  focalX = 0.5
): CropGeometry {
  const safeW = Math.max(16, Math.round(srcWidth));
  const safeH = Math.max(16, Math.round(srcHeight));
  const target = getTargetDimensions(aspectRatio);
  const targetRatio = target.width / target.height;
  const srcRatio = safeW / safeH;

  let cropWidth: number;
  let cropHeight: number;

  if (srcRatio > targetRatio) {
    // Source is wider than target -> crop horizontally
    cropHeight = safeH;
    cropWidth = Math.floor((safeH * targetRatio) / 2) * 2;
  } else {
    // Source is taller than target -> crop vertically
    cropWidth = safeW;
    cropHeight = Math.floor((safeW / targetRatio) / 2) * 2;
  }

  cropWidth = Math.max(2, Math.min(safeW, cropWidth));
  cropHeight = Math.max(2, Math.min(safeH, cropHeight));

  const clampedFocalX = Math.max(0, Math.min(1, Number.isFinite(focalX) ? focalX : 0.5));
  const maxX = Math.max(0, safeW - cropWidth);
  const desiredCenterX = clampedFocalX * safeW;
  const cropX = Math.round(Math.max(0, Math.min(maxX, desiredCenterX - cropWidth / 2)));
  const cropY = Math.round(Math.max(0, (safeH - cropHeight) / 2));

  return {
    outWidth: target.width,
    outHeight: target.height,
    cropWidth,
    cropHeight,
    cropX,
    cropY,
  };
}
