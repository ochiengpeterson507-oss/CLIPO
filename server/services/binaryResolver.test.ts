import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBinaryCandidates } from './binaryResolver';

test('buildBinaryCandidates prioritizes explicit env path and detects Windows WinGet/Scoop/Choco locations', () => {
  const wingetExe = 'C:\\Users\\Alice\\AppData\\Local\\Microsoft\\WinGet\\Links\\yt-dlp.exe';
  const scoopExe = 'C:\\Users\\Alice\\scoop\\shims\\yt-dlp.exe';

  const candidates = buildBinaryCandidates('yt-dlp', {
    platform: 'win32',
    env: {
      YTDLP_PATH: 'D:\\Tools\\yt-dlp.exe',
      LOCALAPPDATA: 'C:\\Users\\Alice\\AppData\\Local',
      USERPROFILE: 'C:\\Users\\Alice',
      ProgramData: 'C:\\ProgramData',
    },
    storageRoot: 'C:\\Projects\\cutline\\storage',
    existingPaths: new Set([wingetExe, scoopExe]),
  });

  assert.equal(candidates[0].command, 'D:\\Tools\\yt-dlp.exe');
  assert.equal(candidates[0].source, 'env');
  assert.ok(candidates.some((c) => c.command === wingetExe && c.source === 'windows_default'));
  assert.ok(candidates.some((c) => c.command === scoopExe && c.source === 'windows_default'));
  assert.ok(
    candidates.some(
      (c) => c.command === 'py' && c.prefixArgs.join(' ') === '-m yt_dlp' && c.source === 'python_module'
    )
  );
});

test('buildBinaryCandidates discovers Windows FFmpeg install folders', () => {
  const ffmpegExe = 'C:\\ffmpeg\\bin\\ffmpeg.exe';
  const candidates = buildBinaryCandidates('ffmpeg', {
    platform: 'win32',
    env: {
      LOCALAPPDATA: 'C:\\Users\\Alice\\AppData\\Local',
      USERPROFILE: 'C:\\Users\\Alice',
    },
    storageRoot: 'C:\\Projects\\cutline\\storage',
    existingPaths: new Set([ffmpegExe]),
  });

  assert.ok(candidates.some((c) => c.command === 'ffmpeg' && c.source === 'path'));
  assert.ok(candidates.some((c) => c.command === ffmpegExe && c.source === 'windows_default'));
});

test('buildBinaryCandidates strips surrounding quotes from Windows paths with spaces', () => {
  const candidates = buildBinaryCandidates('yt-dlp', {
    platform: 'win32',
    env: {
      YTDLP_PATH: '"C:\\Program Files\\Video Tools\\yt-dlp.exe"',
    },
    storageRoot: 'C:\\Users\\Jane Doe\\Cutline\\storage',
    existingPaths: new Set(),
  });

  assert.equal(candidates[0].command, 'C:\\Program Files\\Video Tools\\yt-dlp.exe');
  assert.equal(candidates[0].source, 'env');
});
