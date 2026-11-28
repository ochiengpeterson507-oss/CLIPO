import fs from 'fs';
import os from 'os';
import path from 'path';

export const ALLOWED_VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.m4v',
  '.avi',
]);

export const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/webm',
  'video/x-m4v',
  'video/x-msvideo',
  'video/avi',
  'application/octet-stream', // some browsers send generic mime for .mkv/.mov; extension check still enforces safety
]);

export function resolveConfiguredStorageRoot(
  rawEnvDir: string | undefined,
  cwd = process.cwd(),
  homeDir = os.homedir()
): string {
  const cleaned = (rawEnvDir || './storage').trim().replace(/^["']|["']$/g, '');
  if (!cleaned) {
    return path.resolve(cwd, './storage');
  }
  if (cleaned === '~') {
    return path.resolve(homeDir);
  }
  if (cleaned.startsWith('~/') || cleaned.startsWith('~\\')) {
    return path.resolve(homeDir, cleaned.slice(2));
  }
  return path.resolve(cwd, cleaned);
}

export const STORAGE_ROOT = resolveConfiguredStorageRoot(process.env.STORAGE_DIR);
export const UPLOADS_DIR = path.join(STORAGE_ROOT, 'uploads');
export const CLIPS_DIR = path.join(STORAGE_ROOT, 'clips');
export const THUMBNAILS_DIR = path.join(STORAGE_ROOT, 'thumbnails');
export const SUBTITLES_DIR = path.join(STORAGE_ROOT, 'subtitles');
export const EXPORTS_DIR = path.join(STORAGE_ROOT, 'exports');
export const DB_PATH = path.join(STORAGE_ROOT, 'clipper.db');

const rawMaxMb = Number(process.env.MAX_UPLOAD_MB || '2048');
export const MAX_UPLOAD_BYTES =
  (Number.isFinite(rawMaxMb) && rawMaxMb > 0 ? rawMaxMb : 2048) * 1024 * 1024;

export const GEMINI_MODEL = 'gemini-4-hydrogen';

export function ensureStorageDirectories(): void {
  for (const dir of [
    STORAGE_ROOT,
    UPLOADS_DIR,
    CLIPS_DIR,
    THUMBNAILS_DIR,
    SUBTITLES_DIR,
    EXPORTS_DIR,
  ]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

/**
 * Resolves a filename or relative path strictly inside a base storage directory,
 * blocking any path traversal attempt while supporting Windows drive paths and spaces.
 */
export function resolveSafeStoragePath(
  baseDir: string,
  unsafeFileName: string,
  pathApi: typeof path.posix | typeof path.win32 = path
): string {
  const normalizedBase = pathApi.resolve(baseDir);
  const resolved = pathApi.resolve(normalizedBase, unsafeFileName);
  const relative = pathApi.relative(normalizedBase, resolved);
  if (
    !relative ||
    relative === '.' ||
    relative.startsWith('..') ||
    pathApi.isAbsolute(relative)
  ) {
    throw new Error('Blocked unsafe filesystem path outside storage directory.');
  }
  return resolved;
}

export function sanitizeDownloadFilename(title: string, ext = '.mp4'): string {
  const cleaned = title
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80);
  return `${cleaned || 'clip'}${ext}`;
}

export function getDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirectorySizeBytes(fullPath);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(fullPath).size;
      } catch {
        // Ignore transient unlinked files
      }
    }
  }
  return total;
}

export function safeUnlink(filePath: string | null | undefined, allowedBaseDir: string): void {
  if (!filePath) return;
  try {
    const safePath = resolveSafeStoragePath(allowedBaseDir, path.basename(filePath));
    if (fs.existsSync(safePath)) {
      fs.unlinkSync(safePath);
    }
  } catch {
    // Ignore cleanup errors for already-removed files
  }
}
