import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyYoutubeError,
  isBrowserSafeVideoCodec,
  parseYtdlpProgressLine,
  sanitizeErrorMessage,
} from './youtubeDiagnostics';

test('parseYtdlpProgressLine parses structured template with speed and ETA', () => {
  const update = parseYtdlpProgressLine(
    'CUTLINE_PROGRESS: 50.0%|5242880|10485760|NA|4.20MiB/s|00:05'
  );
  assert.ok(update);
  assert.equal(update.percent, 46);
  assert.match(update.label, /50%/);
  assert.match(update.label, /4\.20MiB\/s/);
  assert.match(update.label, /ETA 00:05/);
});

test('parseYtdlpProgressLine parses fallback download and merger lines', () => {
  const dl = parseYtdlpProgressLine('[download]  75.4% of 40.00MiB at 5.10MiB/s ETA 00:02');
  assert.ok(dl);
  assert.ok(dl.percent > 50 && dl.percent <= 82);

  const merge = parseYtdlpProgressLine('[Merger] Merging formats into "output.mp4"');
  assert.ok(merge);
  assert.equal(merge.percent, 85);
});

test('classifyYoutubeError maps bot checks, private videos, live streams, timeouts, and missing yt-dlp cleanly', () => {
  assert.equal(
    classifyYoutubeError(
      'ERROR: [youtube] J2LHMtwrzTY: Sign in to confirm you’re not a bot. Use --cookies-from-browser'
    ).code,
    'BOT_CHECK'
  );
  assert.equal(
    classifyYoutubeError('ERROR: [youtube] abcdef12345: Private video. Sign in if you have access')
      .code,
    'PRIVATE_VIDEO'
  );
  assert.equal(
    classifyYoutubeError('ERROR: [youtube] abcdef12345: This live event will begin in 2 hours')
      .code,
    'LIVE_STREAM'
  );
  assert.equal(
    classifyYoutubeError('ERROR: [youtube] abcdef12345: Video unavailable').code,
    'UNAVAILABLE'
  );
  assert.equal(
    classifyYoutubeError('Download stalled and timed out after 180s').code,
    'TIMEOUT'
  );
  assert.equal(
    classifyYoutubeError('yt-dlp is not installed on this machine').code,
    'YTDLP_MISSING'
  );
});

test('sanitizeErrorMessage strips Python tracebacks, JS stacks, and local filesystem paths', () => {
  const noisy = [
    'Traceback (most recent call last):',
    '  File "/usr/local/bin/yt-dlp/yt_dlp/YoutubeDL.py", line 1626, in wrapper',
    '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
    'ERROR: [youtube] J2LHMtwrzTY: Unable to extract uploader id at C:\\Users\\dev\\secret\\yt-dlp.exe',
  ].join('\n');

  const cleaned = sanitizeErrorMessage(noisy);
  assert.doesNotMatch(cleaned, /Traceback/i);
  assert.doesNotMatch(cleaned, /YoutubeDL\.py/);
  assert.doesNotMatch(cleaned, /C:\\Users/);
  assert.match(cleaned, /Unable to extract uploader id/);
});

test('isBrowserSafeVideoCodec accepts h264+aac and flags av1/vp9/opus for normalization', () => {
  assert.equal(isBrowserSafeVideoCodec('h264', 'aac'), true);
  assert.equal(isBrowserSafeVideoCodec('h264', null), true);
  assert.equal(isBrowserSafeVideoCodec('av1', 'aac'), false);
  assert.equal(isBrowserSafeVideoCodec('vp9', 'opus'), false);
  assert.equal(isBrowserSafeVideoCodec('h264', 'opus'), false);
});
