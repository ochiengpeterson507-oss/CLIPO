import type {
  AspectRatio,
  CaptionStyleConfig,
  TranscriptSegment,
  TranscriptWord,
} from '../../shared/types';
import { getTargetDimensions, synthesizeWordsForSegment } from '../../shared/clipValidation';

/**
 * Converts a standard #RRGGBB hex color into ASS &HAABBGGRR format.
 */
export function hexToAssColor(hex: string, alphaHex = '00'): string {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `&H${alphaHex}FFFFFF`;
  }
  const r = cleaned.slice(0, 2).toUpperCase();
  const g = cleaned.slice(2, 4).toUpperCase();
  const b = cleaned.slice(4, 6).toUpperCase();
  return `&H${alphaHex.toUpperCase()}${b}${g}${r}`;
}

/**
 * Formats seconds into ASS timestamp format H:MM:SS.cc (centiseconds).
 */
export function formatAssTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalCentis = Math.round(safe * 100);
  const centis = totalCentis % 100;
  const totalSec = Math.floor(totalCentis / 100);
  const secs = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mins = totalMin % 60;
  const hrs = Math.floor(totalMin / 60);
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

function getAssAlignment(position: CaptionStyleConfig['position']): number {
  switch (position) {
    case 'top':
      return 8; // Top-center
    case 'middle':
      return 5; // Middle-center
    case 'bottom':
    default:
      return 2; // Bottom-center
  }
}

function chunkWords(words: TranscriptWord[], maxWordsPerLine: number): TranscriptWord[][] {
  const chunkSize = Math.max(1, Math.min(10, Math.round(maxWordsPerLine || 4)));
  const chunks: TranscriptWord[][] = [];
  for (let i = 0; i < words.length; i += chunkSize) {
    chunks.push(words.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Generates an ASS (Advanced SubStation Alpha) subtitle script with optional
 * word-level active highlight styling suitable for FFmpeg libass burn-in.
 */
export function generateAssSubtitles(
  segments: TranscriptSegment[],
  config: CaptionStyleConfig,
  aspectRatio: AspectRatio,
  fallbackText?: string,
  clipDurationSec?: number
): string {
  const { width, height } = getTargetDimensions(aspectRatio);
  const alignment = getAssAlignment(config.position);
  const marginV =
    config.position === 'bottom'
      ? Math.round(height * 0.14)
      : config.position === 'top'
        ? Math.round(height * 0.1)
        : 0;
  const marginH = Math.round(width * 0.08);

  const primaryColor = hexToAssColor(config.textColor, '00');
  const highlightColor = hexToAssColor(config.highlightColor, '00');
  const outlineColor = config.backgroundStyle === 'box' ? '&H800B0D11' : '&H00000000';
  const backColor = config.backgroundStyle === 'box' ? '&H990B0D11' : '&H80000000';
  const borderStyle = config.backgroundStyle === 'box' ? 3 : 1;
  const outline =
    config.backgroundStyle === 'none'
      ? 0
      : config.backgroundStyle === 'box'
        ? Math.max(8, config.outlineWidth * 3)
        : Math.max(1, config.outlineWidth);
  const shadow = config.backgroundStyle === 'none' ? 0 : 2;
  const boldFlag = config.bold ? -1 : 0;

  // Scale font size slightly for landscape vs vertical play resolution
  const scaledFontSize =
    aspectRatio === '16:9'
      ? Math.round(config.fontSize * 0.85)
      : Math.round(config.fontSize);

  const header = [
    '[Script Info]',
    'Title: Cutline Generated Captions',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${config.fontFamily},${scaledFontSize},${primaryColor},${highlightColor},${outlineColor},${backColor},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${alignment},${marginH},${marginH},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  let effectiveSegments = segments.filter((s) => s.text && s.text.trim().length > 0);
  if (effectiveSegments.length === 0 && fallbackText && fallbackText.trim().length > 0) {
    effectiveSegments = [
      {
        id: 'fallback-1',
        startSec: 0,
        endSec: Math.max(1, clipDurationSec ?? 5),
        text: fallbackText.trim(),
      },
    ];
  }

  const useWordHighlight =
    config.preset === 'bold_highlight' ||
    config.preset === 'viral_large' ||
    config.preset === 'custom';

  const events: string[] = [];

  for (const seg of effectiveSegments) {
    const words = synthesizeWordsForSegment(seg);
    if (words.length === 0) continue;

    const groups = chunkWords(words, config.maxWordsPerLine);

    for (const group of groups) {
      const groupStart = group[0].startSec;
      const groupEnd = group[group.length - 1].endSec;
      if (groupEnd <= groupStart) continue;

      if (!useWordHighlight) {
        const rawLine = group.map((w) => w.word).join(' ');
        const formatted = config.uppercase ? rawLine.toUpperCase() : rawLine;
        events.push(
          `Dialogue: 0,${formatAssTimestamp(groupStart)},${formatAssTimestamp(groupEnd)},Default,,0,0,0,,${escapeAssText(formatted)}`
        );
      } else {
        // Emit one dialogue event per active word in the phrase so the active word pops in highlight color
        for (let activeIdx = 0; activeIdx < group.length; activeIdx++) {
          const wStart = group[activeIdx].startSec;
          const wEnd =
            activeIdx < group.length - 1
              ? Math.max(wStart + 0.04, group[activeIdx + 1].startSec)
              : Math.max(wStart + 0.04, group[activeIdx].endSec);

          const lineParts = group.map((w, idx) => {
            const label = escapeAssText(config.uppercase ? w.word.toUpperCase() : w.word);
            if (idx === activeIdx) {
              return `{\\c${highlightColor}}${label}{\\c${primaryColor}}`;
            }
            return label;
          });

          events.push(
            `Dialogue: 0,${formatAssTimestamp(wStart)},${formatAssTimestamp(wEnd)},Default,,0,0,0,,${lineParts.join(' ')}`
          );
        }
      }
    }
  }

  return [...header, ...events, ''].join('\n');
}
