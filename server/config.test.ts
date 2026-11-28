import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { resolveConfiguredStorageRoot, resolveSafeStoragePath } from './config';
import { escapeFfmpegFilterPath } from './services/ffmpeg';

test('resolveSafeStoragePath allows Windows paths with spaces and blocks traversal', () => {
  const base = 'C:\\Users\\Jane Doe\\My Videos\\Cutline Storage\\uploads';
  const safe = resolveSafeStoragePath(base, 'clip 01.mp4', path.win32);
  assert.equal(safe, 'C:\\Users\\Jane Doe\\My Videos\\Cutline Storage\\uploads\\clip 01.mp4');

  assert.throws(
    () => resolveSafeStoragePath(base, '..\\secret.db', path.win32),
    /Blocked unsafe filesystem path/
  );
  assert.throws(
    () => resolveSafeStoragePath(base, 'D:\\Other\\evil.mp4', path.win32),
    /Blocked unsafe filesystem path/
  );
});

test('resolveConfiguredStorageRoot strips quotes and expands home directory', () => {
  assert.equal(
    resolveConfiguredStorageRoot('"./my storage"', '/work/app', '/home/user'),
    '/work/app/my storage'
  );
  assert.equal(
    resolveConfiguredStorageRoot('~/Cutline Clips', '/work/app', '/home/user'),
    '/home/user/Cutline Clips'
  );
});

test('escapeFfmpegFilterPath escapes Windows drive letters, spaces, quotes, and brackets safely', () => {
  const escaped = escapeFfmpegFilterPath("C:\\Users\\O'Brien [Studio]\\My Clips\\sub.ass");
  assert.match(escaped, /^C\\:\/Users\/O'\\''Brien \\\[Studio\\\]\/My Clips\/sub\.ass$/);
});
