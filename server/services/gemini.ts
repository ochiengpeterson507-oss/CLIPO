import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs';
import type { TranscriptSegment } from '../../shared/types';
import {
  type NormalizedAiClip,
  validateAndNormalizeAiClips,
} from '../../shared/clipValidation';
import { GEMINI_MODEL } from '../config';

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file (or Settings > Secrets) and restart the server to enable AI video analysis.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface VideoAnalysisResult {
  transcript: TranscriptSegment[];
  clips: NormalizedAiClip[];
}

async function waitForFileActive(
  ai: GoogleGenAI,
  fileName: string,
  maxWaitMs = 180000
): Promise<{ uri: string; mimeType: string }> {
  const started = Date.now();
  while (Date.now() - started < maxWaitMs) {
    const info = await ai.files.get({ name: fileName });
    if (info.state === 'ACTIVE' && info.uri) {
      return {
        uri: info.uri,
        mimeType: info.mimeType || 'video/mp4',
      };
    }
    if (info.state === 'FAILED') {
      throw new Error('Gemini file processing failed for the uploaded video.');
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('Timed out waiting for Gemini to process the uploaded video.');
}

const ANALYSIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    transcript: {
      type: Type.ARRAY,
      description:
        'Chronological timestamped transcript of spoken dialogue in the video, broken into natural sentence-level segments.',
      items: {
        type: Type.OBJECT,
        properties: {
          startSec: {
            type: Type.NUMBER,
            description: 'Segment start timestamp in seconds.',
          },
          endSec: {
            type: Type.NUMBER,
            description: 'Segment end timestamp in seconds.',
          },
          speaker: {
            type: Type.STRING,
            description: 'Optional speaker label such as Speaker 1 or Host.',
          },
          text: {
            type: Type.STRING,
            description: 'Exact spoken words in this segment.',
          },
        },
        required: ['startSec', 'endSec', 'text'],
      },
    },
    clips: {
      type: Type.ARRAY,
      description:
        'Ranked standalone short-form clip suggestions with strong hooks and complete thoughts.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Compelling short-form title for this clip.',
          },
          hook: {
            type: Type.STRING,
            description: 'Attention-grabbing opening hook statement.',
          },
          startSec: {
            type: Type.NUMBER,
            description: 'Exact start timestamp in seconds matching the video.',
          },
          endSec: {
            type: Type.NUMBER,
            description: 'Exact end timestamp in seconds matching the video.',
          },
          transcript: {
            type: Type.STRING,
            description: 'Full spoken transcript of this clip range.',
          },
          description: {
            type: Type.STRING,
            description: 'Concise summary of what happens in this clip.',
          },
          reason: {
            type: Type.STRING,
            description: 'Why this moment will perform well as a short clip.',
          },
          engagementScore: {
            type: Type.INTEGER,
            description: 'Estimated engagement score from 1 to 100.',
          },
          category: {
            type: Type.STRING,
            description:
              'Category such as Strong Hook, Educational, Story, Advice, Funny, Opinion, or Discussion.',
          },
          openingText: {
            type: Type.STRING,
            description: 'Suggested short opening overlay text for the first 2 seconds.',
          },
          speakerPosition: {
            type: Type.STRING,
            description:
              'Where the main speaker appears horizontally in the frame: left, center, right, or split (if two people are side by side).',
          },
        },
        required: [
          'title',
          'hook',
          'startSec',
          'endSec',
          'transcript',
          'description',
          'reason',
          'engagementScore',
          'category',
          'openingText',
          'speakerPosition',
        ],
      },
    },
  },
  required: ['transcript', 'clips'],
};

export async function analyzeVideoWithGemini(
  options: {
    videoPath: string;
    mimeType: string;
    videoDuration: number;
    preferredClipDurationSec: number;
  },
  onStage?: (stage: 'analyzing' | 'transcribing' | 'discovering_clips', progress: number, label: string) => void
): Promise<VideoAnalysisResult> {
  const ai = createGeminiClient();
  const stat = fs.statSync(options.videoPath);
  const inlineThresholdBytes = 15 * 1024 * 1024; // 15 MB

  let uploadedFileName: string | null = null;

  try {
    onStage?.('analyzing', 15, 'Preparing video for Gemini multimodal analysis...');

    let mediaPart: Record<string, unknown>;

    if (stat.size <= inlineThresholdBytes) {
      const base64 = fs.readFileSync(options.videoPath).toString('base64');
      mediaPart = {
        inlineData: {
          mimeType: options.mimeType || 'video/mp4',
          data: base64,
        },
      };
    } else {
      onStage?.('analyzing', 25, 'Uploading video to Gemini Files API...');
      const uploadRes = await ai.files.upload({
        file: options.videoPath,
        config: {
          mimeType: options.mimeType || 'video/mp4',
        },
      });
      if (!uploadRes.name) {
        throw new Error('Gemini file upload did not return a file reference.');
      }
      uploadedFileName = uploadRes.name;
      onStage?.('analyzing', 40, 'Waiting for Gemini to index video frames & audio...');
      const active = await waitForFileActive(ai, uploadRes.name);
      mediaPart = {
        fileData: {
          fileUri: active.uri,
          mimeType: active.mimeType,
        },
      };
    }

    onStage?.('transcribing', 55, 'Transcribing speech and analyzing narrative moments...');

    const prompt = [
      `Analyze this video (exact total duration: ${options.videoDuration.toFixed(2)} seconds).`,
      '1. Produce an accurate, chronological timestamped transcript of the spoken audio in `transcript`.',
      '   - Every startSec and endSec MUST be within [0, ' + options.videoDuration.toFixed(2) + '].',
      '   - Break segments at natural sentence or clause boundaries.',
      '2. Identify the strongest standalone short-form clips in `clips`.',
      `   - Target clip length around ${Math.min(options.preferredClipDurationSec, Math.max(5, Math.round(options.videoDuration)))} seconds when possible, or shorter if the source video itself is short.`,
      '   - Look for strong hooks, interesting discussions, educational insights, valuable advice, funny moments, emotional stories, surprising statements, or memorable opinions.',
      '   - NEVER cut sentences in half, NEVER start on slow filler or silence, NEVER end before the point is complete, and NEVER produce duplicate overlapping clips covering the same moment.',
      '   - Observe the video framing and set speakerPosition to "left", "center", "right", or "split" (for two side-by-side speakers).',
      '   - Score each clip realistically from 1 to 100 in engagementScore.',
      'Return strictly valid JSON matching the schema.',
    ].join('\n');

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: {
        parts: [mediaPart, { text: prompt }],
      },
      config: {
        systemInstruction:
          'You are an expert short-form video editor and content strategist. Always provide exact, grounded timestamps strictly within the actual video duration.',
        responseMimeType: 'application/json',
        responseSchema: ANALYSIS_RESPONSE_SCHEMA,
      },
    });

    onStage?.('discovering_clips', 85, 'Validating AI timestamps and ranking clip suggestions...');

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new Error('Gemini returned an empty response for this video.');
    }

    const parsed = JSON.parse(rawText) as {
      transcript?: Array<{
        startSec?: unknown;
        endSec?: unknown;
        text?: unknown;
        speaker?: unknown;
      }>;
      clips?: unknown[];
    };

    const transcript: TranscriptSegment[] = (parsed.transcript ?? [])
      .map((seg): TranscriptSegment | null => {
        const startSec = Math.max(0, Math.min(options.videoDuration, Number(seg.startSec) || 0));
        const endSec = Math.max(
          startSec,
          Math.min(options.videoDuration, Number(seg.endSec) || startSec)
        );
        const text = typeof seg.text === 'string' ? seg.text.trim() : '';
        if (!text || endSec <= startSec) return null;
        return {
          id: crypto.randomUUID(),
          startSec: Math.round(startSec * 100) / 100,
          endSec: Math.round(endSec * 100) / 100,
          text,
          speaker: typeof seg.speaker === 'string' && seg.speaker.trim() ? seg.speaker.trim() : undefined,
        };
      })
      .filter((s): s is TranscriptSegment => s !== null)
      .sort((a, b) => a.startSec - b.startSec);

    const clips = validateAndNormalizeAiClips(
      (parsed.clips ?? []) as Array<Record<string, unknown>>,
      options.videoDuration
    );

    return { transcript, clips };
  } finally {
    if (uploadedFileName) {
      try {
        await ai.files.delete({ name: uploadedFileName });
      } catch {
        // Ignore cleanup failures
      }
    }
  }
}
