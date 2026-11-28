import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CAPTION_PRESETS } from '../../shared/clipValidation';
import {
  formatAssTimestamp,
  generateAssSubtitles,
  hexToAssColor,
} from './subtitles';

test('hexToAssColor converts RGB hex to ASS BGR format', () => {
  assert.equal(hexToAssColor('#F59E0B'), '&H000B9EF5');
  assert.equal(hexToAssColor('#FFFFFF'), '&H00FFFFFF');
  assert.equal(hexToAssColor('invalid'), '&H00FFFFFF');
});

test('formatAssTimestamp outputs H:MM:SS.cc', () => {
  assert.equal(formatAssTimestamp(0), '0:00:00.00');
  assert.equal(formatAssTimestamp(65.43), '0:01:05.43');
});

test('generateAssSubtitles produces valid ASS output for clean and word-highlighted presets', () => {
  const segments = [
    {
      id: 's1',
      startSec: 0,
      endSec: 2.5,
      text: 'This is a real test caption',
    },
  ];

  const cleanAss = generateAssSubtitles(
    segments,
    DEFAULT_CAPTION_PRESETS.clean,
    '9:16'
  );
  assert.match(cleanAss, /PlayResX: 1080/);
  assert.match(cleanAss, /PlayResY: 1920/);
  assert.match(cleanAss, /Dialogue: 0,0:00:00\.00,/);
  assert.match(cleanAss, /This is a real test caption/);

  const highlightAss = generateAssSubtitles(
    segments,
    DEFAULT_CAPTION_PRESETS.bold_highlight,
    '9:16'
  );
  assert.match(highlightAss, /\{\\c&H000B9EF5\}/);
});
