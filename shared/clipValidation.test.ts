import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCropGeometry,
  extractClipTranscript,
  formatBytes,
  formatTimecode,
  parseTimecode,
  validateAndNormalizeAiClips,
  validateClipRange,
} from './clipValidation';

test('formatTimecode and parseTimecode round-trip cleanly', () => {
  assert.equal(formatTimecode(0), '00:00');
  assert.equal(formatTimecode(65.4, true), '01:05.4');
  assert.equal(formatTimecode(3661), '01:01:01');

  assert.equal(parseTimecode('01:05.5'), 65.5);
  assert.equal(parseTimecode('01:01:01'), 3661);
  assert.equal(parseTimecode('42.25'), 42.25);
  assert.equal(parseTimecode('invalid'), null);
  assert.equal(parseTimecode('01:75'), null);
});

test('validateClipRange enforces bounds and minimum duration', () => {
  const valid = validateClipRange(10, 40, 120, 1);
  assert.equal(valid.valid, true);
  assert.equal(valid.duration, 30);

  const clampedEnd = validateClipRange(100, 150, 120, 1);
  assert.equal(clampedEnd.valid, true);
  assert.equal(clampedEnd.endSec, 120);
  assert.equal(clampedEnd.duration, 20);

  const inverted = validateClipRange(50, 20, 120, 1);
  assert.equal(inverted.valid, false);

  const tooShort = validateClipRange(10, 10.2, 120, 1);
  assert.equal(tooShort.valid, false);
});

test('validateAndNormalizeAiClips filters invalid ranges, deduplicates overlaps, and sorts by score', () => {
  const raw = [
    {
      title: 'Out of bounds clip',
      startSec: 200,
      endSec: 240,
      engagementScore: 99,
    },
    {
      title: 'Lower score overlapping clip',
      startSec: 12,
      endSec: 40,
      engagementScore: 72,
      speakerPosition: 'left',
    },
    {
      title: 'Top viral hook',
      startSec: 10,
      endSec: 42,
      engagementScore: 94,
      speakerPosition: 'right',
      category: 'Strong Hook',
    },
    {
      title: 'Two person debate',
      startSec: 60,
      endSec: 95,
      engagementScore: 88,
      speakerPosition: 'split',
    },
  ];

  const clips = validateAndNormalizeAiClips(raw, 120);
  assert.equal(clips.length, 2);
  assert.equal(clips[0].title, 'Top viral hook');
  assert.equal(clips[0].engagementScore, 94);
  assert.equal(clips[0].focalX, 0.72);
  assert.equal(clips[1].title, 'Two person debate');
  assert.equal(clips[1].reframeMode, 'split_screen');
});

test('computeCropGeometry computes valid even crop dimensions for 9:16, 1:1, and 16:9', () => {
  const vertical = computeCropGeometry(1920, 1080, '9:16', 0.5);
  assert.equal(vertical.outWidth, 1080);
  assert.equal(vertical.outHeight, 1920);
  assert.equal(vertical.cropHeight, 1080);
  assert.equal(vertical.cropWidth, 606);
  assert.equal(vertical.cropWidth % 2, 0);
  assert.equal(vertical.cropX, Math.round((1920 - 606) / 2));

  const leftFocus = computeCropGeometry(1920, 1080, '9:16', 0.0);
  assert.equal(leftFocus.cropX, 0);

  const rightFocus = computeCropGeometry(1920, 1080, '9:16', 1.0);
  assert.equal(rightFocus.cropX, 1920 - rightFocus.cropWidth);

  const square = computeCropGeometry(1920, 1080, '1:1', 0.5);
  assert.equal(square.cropWidth, 1080);
  assert.equal(square.cropHeight, 1080);
});

test('extractClipTranscript shifts segment timestamps relative to clip start', () => {
  const segments = [
    { id: '1', startSec: 0, endSec: 5, text: 'Intro' },
    { id: '2', startSec: 10, endSec: 16, text: 'Main hook starts here' },
    { id: '3', startSec: 16, endSec: 22, text: 'And lands the punchline' },
    { id: '4', startSec: 30, endSec: 35, text: 'Later topic' },
  ];

  const extracted = extractClipTranscript(segments, 10, 22);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].startSec, 0);
  assert.equal(extracted[0].endSec, 6);
  assert.equal(extracted[1].startSec, 6);
  assert.equal(extracted[1].endSec, 12);
});

test('formatBytes renders clean human-readable sizes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1048576 * 12.5), '12.5 MB');
});
