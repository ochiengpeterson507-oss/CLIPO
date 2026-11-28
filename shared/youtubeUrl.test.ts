import assert from 'node:assert/strict';
import test from 'node:test';
import { parseYoutubeUrl } from './youtubeUrl';

test('parseYoutubeUrl accepts standard watch, youtu.be, shorts, live, embed, and mobile URLs', () => {
  const cases = [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL123',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ?si=abcdef',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ?feature=share',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
  ];

  for (const url of cases) {
    const res = parseYoutubeUrl(url);
    assert.equal(res.valid, true, `Expected valid for ${url}`);
    if (res.valid) {
      assert.equal(res.videoId, 'dQw4w9WgXcQ');
      assert.equal(res.canonicalUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    }
  }
});

test('parseYoutubeUrl rejects non-YouTube hosts, private IPs, credentials, and invalid IDs', () => {
  const badCases = [
    '',
    'not a url',
    'https://example.com/watch?v=dQw4w9WgXcQ',
    'http://127.0.0.1/watch?v=dQw4w9WgXcQ',
    'http://localhost:3000/watch?v=dQw4w9WgXcQ',
    'http://169.254.169.254/latest/meta-data',
    'https://evil-youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.org/watch?v=dQw4w9WgXcQ',
    'https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=invalid$chars',
    'https://www.youtube.com/@channelname',
  ];

  for (const url of badCases) {
    const res = parseYoutubeUrl(url);
    assert.equal(res.valid, false, `Expected invalid for ${url}`);
  }
});
