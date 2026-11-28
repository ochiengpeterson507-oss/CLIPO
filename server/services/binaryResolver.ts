import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { BinaryDiscoverySource } from '../../shared/types';
import { STORAGE_ROOT } from '../config';

export interface ResolvedBinary {
  command: string;
  prefixArgs: string[];
  resolvedPath: string;
  source: BinaryDiscoverySource;
  version: string;
}

export interface BinaryCandidate {
  command: string;
  prefixArgs: string[];
  source: BinaryDiscoverySource;
}

export interface CandidateBuilderEnv {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  storageRoot: string;
  existingPaths?: Set<string>;
}

/**
 * Pure helper that builds ordered candidate executables for yt-dlp, ffmpeg, or ffprobe.
 * On Windows, checks explicit env vars, project-local bin, PATH, and standard WinGet/Scoop/Chocolatey/Python folders
 * so binaries installed via winget work immediately even if the current terminal PATH was not refreshed.
 */
export function buildBinaryCandidates(
  tool: 'yt-dlp' | 'ffmpeg' | 'ffprobe',
  options: CandidateBuilderEnv
): BinaryCandidate[] {
  const { platform, env, storageRoot } = options;
  const isWin = platform === 'win32';
  const ext = isWin ? '.exe' : '';
  const exeName = `${tool}${ext}`;
  const candidates: BinaryCandidate[] = [];
  const seen = new Set<string>();

  const pushUnique = (command: string, prefixArgs: string[], source: BinaryDiscoverySource) => {
    const key = `${command}::${prefixArgs.join(' ')}`.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push({ command, prefixArgs, source });
    }
  };

  // 1. Explicit environment variable override (strip accidental quotes from Windows "Copy as path")
  const envKey =
    tool === 'yt-dlp' ? 'YTDLP_PATH' : tool === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH';
  const envVal = env[envKey]?.trim().replace(/^["']|["']$/g, '');
  if (envVal) {
    pushUnique(envVal, [], 'env');
  }

  // 2. Direct PATH lookup
  pushUnique(tool, [], 'path');
  if (isWin) {
    pushUnique(exeName, [], 'path');
  }

  // 3. Project-local storage/bin folder
  const localBinPath = path.join(storageRoot, 'bin', exeName);
  pushUnique(localBinPath, [], 'local_bin');

  // 4. Platform-specific well-known install paths
  const pathExists = (p: string): boolean => {
    if (options.existingPaths) return options.existingPaths.has(p);
    try {
      return fs.existsSync(p) && fs.statSync(p).isFile();
    } catch {
      return false;
    }
  };

  const dirExists = (d: string): boolean => {
    try {
      return fs.existsSync(d) && fs.statSync(d).isDirectory();
    } catch {
      return false;
    }
  };

  if (isWin) {
    const localAppData = env.LOCALAPPDATA || '';
    const appData = env.APPDATA || '';
    const userProfile = env.USERPROFILE || '';
    const programData = env.ProgramData || 'C:\\ProgramData';
    const programFiles = env.ProgramFiles || 'C:\\Program Files';

    const staticWinPaths: string[] = [];
    if (localAppData) {
      staticWinPaths.push(path.win32.join(localAppData, 'Microsoft', 'WinGet', 'Links', exeName));
    }
    if (userProfile) {
      staticWinPaths.push(path.win32.join(userProfile, 'scoop', 'shims', exeName));
      staticWinPaths.push(path.win32.join(userProfile, '.local', 'bin', exeName));
    }
    staticWinPaths.push(path.win32.join(programData, 'chocolatey', 'bin', exeName));

    if (tool === 'yt-dlp') {
      staticWinPaths.push(path.win32.join('C:\\yt-dlp', exeName));
      if (localAppData) {
        staticWinPaths.push(path.win32.join(localAppData, 'Programs', 'yt-dlp', exeName));
      }
    }

    if (tool === 'ffmpeg' || tool === 'ffprobe') {
      staticWinPaths.push(path.win32.join('C:\\ffmpeg', 'bin', exeName));
      staticWinPaths.push(path.win32.join(programFiles, 'ffmpeg', 'bin', exeName));
      staticWinPaths.push(path.win32.join(programFiles, 'FFmpeg', 'bin', exeName));
    }

    for (const candidatePath of staticWinPaths) {
      if (pathExists(candidatePath)) {
        pushUnique(candidatePath, [], 'windows_default');
      }
    }

    // Scan WinGet Packages folder for yt-dlp / Gyan.FFmpeg if shim wasn't linked yet
    if (!options.existingPaths && localAppData) {
      const wingetPackages = path.win32.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
      if (dirExists(wingetPackages)) {
        try {
          for (const pkgEntry of fs.readdirSync(wingetPackages)) {
            const lowerPkg = pkgEntry.toLowerCase();
            if (tool === 'yt-dlp' && lowerPkg.includes('yt-dlp')) {
              const direct = path.win32.join(wingetPackages, pkgEntry, exeName);
              if (pathExists(direct)) pushUnique(direct, [], 'windows_default');
            }
            if ((tool === 'ffmpeg' || tool === 'ffprobe') && lowerPkg.includes('ffmpeg')) {
              const pkgRoot = path.win32.join(wingetPackages, pkgEntry);
              const directBin = path.win32.join(pkgRoot, 'bin', exeName);
              if (pathExists(directBin)) pushUnique(directBin, [], 'windows_default');
              if (dirExists(pkgRoot)) {
                for (const sub of fs.readdirSync(pkgRoot)) {
                  const nested = path.win32.join(pkgRoot, sub, 'bin', exeName);
                  if (pathExists(nested)) pushUnique(nested, [], 'windows_default');
                }
              }
            }
          }
        } catch {
          // Ignore unreadable WinGet folder
        }
      }

      // Scan Python user/program Scripts folders on Windows for pip-installed yt-dlp.exe
      if (tool === 'yt-dlp') {
        const pythonRoots = [
          path.win32.join(localAppData, 'Programs', 'Python'),
          appData ? path.win32.join(appData, 'Python') : '',
        ].filter(Boolean);

        for (const pyRoot of pythonRoots) {
          if (!dirExists(pyRoot)) continue;
          try {
            for (const pyVer of fs.readdirSync(pyRoot)) {
              const scriptExe = path.win32.join(pyRoot, pyVer, 'Scripts', exeName);
              if (pathExists(scriptExe)) {
                pushUnique(scriptExe, [], 'windows_default');
              }
            }
          } catch {
            // Ignore unreadable Python folder
          }
        }
      }
    }
  } else {
    const unixDefaults = [
      `/usr/local/bin/${tool}`,
      `/usr/bin/${tool}`,
      `/opt/homebrew/bin/${tool}`,
      env.HOME ? path.posix.join(env.HOME, '.local', 'bin', tool) : '',
    ].filter(Boolean);

    for (const candidatePath of unixDefaults) {
      if (pathExists(candidatePath)) {
        pushUnique(candidatePath, [], 'path');
      }
    }
  }

  // 5. Python module fallback for yt-dlp (works when pip installed without Scripts on PATH)
  if (tool === 'yt-dlp') {
    if (isWin) {
      pushUnique('py', ['-m', 'yt_dlp'], 'python_module');
      pushUnique('python', ['-m', 'yt_dlp'], 'python_module');
      pushUnique('python3', ['-m', 'yt_dlp'], 'python_module');
    } else {
      pushUnique('python3', ['-m', 'yt_dlp'], 'python_module');
      pushUnique('python', ['-m', 'yt_dlp'], 'python_module');
    }
  }

  return candidates;
}

function probeCandidate(
  candidate: BinaryCandidate,
  versionArg: string,
  timeoutMs = 8000
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    try {
      const child = spawn(candidate.command, [...candidate.prefixArgs, versionArg], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish(null);
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });

      child.on('error', () => {
        clearTimeout(timer);
        finish(null);
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        const firstLine = stdout.trim().split(/\r?\n/)[0]?.trim() || '';
        if (code === 0 && firstLine) {
          finish(firstLine);
        } else {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}

interface CacheEntry {
  value: ResolvedBinary | null;
  checkedAt: number;
}

const CACHE_TTL_MS = 15_000;
const cache = new Map<string, CacheEntry>();

export function clearBinaryResolverCache(): void {
  cache.clear();
}

export async function resolveBinary(
  tool: 'yt-dlp' | 'ffmpeg' | 'ffprobe',
  forceRefresh = false
): Promise<ResolvedBinary | null> {
  const now = Date.now();
  const cached = cache.get(tool);
  if (!forceRefresh && cached && now - cached.checkedAt < CACHE_TTL_MS) {
    return cached.value;
  }

  const versionArg = tool === 'yt-dlp' ? '--version' : '-version';
  const candidates = buildBinaryCandidates(tool, {
    platform: process.platform,
    env: process.env,
    storageRoot: STORAGE_ROOT,
  });

  for (const candidate of candidates) {
    const version = await probeCandidate(candidate, versionArg);
    if (version) {
      const resolvedPath =
        candidate.prefixArgs.length > 0
          ? `${candidate.command} ${candidate.prefixArgs.join(' ')}`
          : candidate.command;
      const result: ResolvedBinary = {
        command: candidate.command,
        prefixArgs: candidate.prefixArgs,
        resolvedPath,
        source: candidate.source,
        version,
      };
      cache.set(tool, { value: result, checkedAt: now });
      return result;
    }
  }

  cache.set(tool, { value: null, checkedAt: now });
  return null;
}
