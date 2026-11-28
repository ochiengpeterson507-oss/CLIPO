import {
  AlertCircle,
  CheckCircle2,
  FileVideo,
  Link2,
  Loader2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  ProcessingJob,
  Project,
  SystemHealth,
  YoutubePreview,
} from '../../shared/types';
import { formatBytes } from '../../shared/clipValidation';
import { parseYoutubeUrl } from '../../shared/youtubeUrl';
import {
  fetchJobStatus,
  fetchYoutubeInfo,
  importYoutubeProject,
  uploadProjectVideo,
} from '../lib/api';

interface UploadProjectViewProps {
  health: SystemHealth | null;
  onProjectCreated: (project: Project) => void;
  onCancel: () => void;
}

const ACCEPTED_EXTENSIONS = ['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi'];

export function UploadProjectView({
  health,
  onProjectCreated,
  onCancel,
}: UploadProjectViewProps) {
  const [sourceMode, setSourceMode] = useState<'file' | 'youtube'>('file');

  // File upload state
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // YouTube import state
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [preview, setPreview] = useState<YoutubePreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [activeImportJob, setActiveImportJob] = useState<ProcessingJob | null>(null);
  const [startingYoutube, setStartingYoutube] = useState(false);

  const ffmpegMissing = health ? !health.ffmpeg.available : false;
  const ytdlpMissing = health ? !health.ytdlp.available : false;
  const isBusy = uploading || startingYoutube || Boolean(activeImportJob && activeImportJob.status !== 'failed' && activeImportJob.status !== 'completed');

  // Auto-fetch preview metadata when a valid YouTube link is pasted
  useEffect(() => {
    if (sourceMode !== 'youtube') return;
    const trimmed = youtubeUrl.trim();
    if (!trimmed) {
      setPreview(null);
      return;
    }

    const parsed = parseYoutubeUrl(trimmed);
    if (!parsed.valid) {
      setPreview(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingPreview(true);
      setError(null);
      try {
        const info = await fetchYoutubeInfo(parsed.canonicalUrl);
        if (!cancelled) {
          setPreview(info);
          setYoutubeTitle((prev) => (prev.trim() ? prev : info.title));
        }
      } catch {
        if (!cancelled) {
          setPreview(null);
        }
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [youtubeUrl, sourceMode]);

  // Poll active YouTube download job until completion or failure
  useEffect(() => {
    if (!activeImportJob) return;
    if (activeImportJob.status === 'completed' || activeImportJob.status === 'failed') return;

    const timer = setInterval(async () => {
      try {
        const data = await fetchJobStatus(activeImportJob.id);
        setActiveImportJob(data.job);
        if (data.job.status === 'completed' && data.project) {
          onProjectCreated(data.project);
        } else if (data.job.status === 'failed') {
          setError(data.job.errorMessage || 'YouTube download failed.');
        }
      } catch {
        // Keep polling on transient error
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [activeImportJob, onProjectCreated]);

  const validateAndSelectFile = (selected: File | null) => {
    setError(null);
    if (!selected) return;
    const lowerName = selected.name.toLowerCase();
    const isAllowed = ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!isAllowed) {
      setError(
        `Unsupported video format. Choose one of: ${ACCEPTED_EXTENSIONS.join(', ')}.`
      );
      return;
    }
    setFile(selected);
    if (!title.trim()) {
      const baseName = selected.name.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ').trim();
      setTitle(baseName);
    }
  };

  const handleFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Select a video file to upload.');
      return;
    }
    setUploading(true);
    setProgress(0);
    setError(null);

    try {
      const project = await uploadProjectVideo(file, title, (pct) => {
        setProgress(pct);
      });
      onProjectCreated(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload video.');
      setUploading(false);
    }
  };

  const handleYoutubeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = parseYoutubeUrl(youtubeUrl);
    if (!parsed.valid) {
      setError(parsed.error);
      return;
    }

    setStartingYoutube(true);
    try {
      const { job } = await importYoutubeProject(parsed.canonicalUrl, youtubeTitle.trim());
      setActiveImportJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start YouTube import.');
    } finally {
      setStartingYoutube(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 lg:px-8 space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-50">New Video Project</h1>
          <p className="text-sm text-slate-400">
            Upload a local recording or paste a YouTube link. Source videos are stored locally and never modified during clipping.
          </p>
        </div>

        {/* Source Switcher */}
        <div
          role="tablist"
          aria-label="Video import source"
          className="flex items-center gap-1 rounded-lg bg-[#12161F] p-1 border border-white/[0.08] shrink-0 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === 'file'}
            disabled={isBusy}
            onClick={() => {
              setSourceMode('file');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              sourceMode === 'file'
                ? 'bg-white/[0.1] text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Upload File</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === 'youtube'}
            disabled={isBusy}
            onClick={() => {
              setSourceMode('youtube');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              sourceMode === 'youtube'
                ? 'bg-white/[0.1] text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>YouTube Link</span>
          </button>
        </div>
      </div>

      {ffmpegMissing && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/[0.08] p-4 text-sm text-red-200">
          FFmpeg and FFprobe must be installed on your computer before importing videos so metadata and thumbnails can be extracted.
        </div>
      )}

      {sourceMode === 'file' ? (
        <form onSubmit={handleFileSubmit} className="space-y-6">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const dropped = e.dataTransfer.files?.[0] ?? null;
              validateAndSelectFile(dropped);
            }}
            className={`rounded-xl border border-dashed p-8 text-center transition-colors ${
              dragActive
                ? 'border-amber-400 bg-amber-500/[0.06]'
                : 'border-white/[0.14] bg-[#12161F]'
            }`}
          >
            <input
              ref={inputRef}
              id="video-file-input"
              type="file"
              accept={ACCEPTED_EXTENSIONS.join(',')}
              disabled={uploading}
              onChange={(e) => validateAndSelectFile(e.target.files?.[0] ?? null)}
              className="sr-only"
            />

            {!file ? (
              <div className="space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-white/[0.05] text-amber-400">
                  <Upload className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-100">
                    Drop a video file here, or browse from disk
                  </p>
                  <p className="text-xs text-slate-400 font-mono">
                    MP4 · MOV · MKV · WebM · M4V · AVI — up to 2 GB
                  </p>
                </div>
                <label
                  htmlFor="video-file-input"
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/[0.14] bg-white/[0.05] px-4 py-2 text-xs font-medium text-slate-100 hover:bg-white/[0.1] transition-colors"
                >
                  Choose Video File
                </label>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-left">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                    <FileVideo className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate">{file.name}</p>
                    <p className="text-xs text-slate-400 font-mono tabular-nums">
                      {formatBytes(file.size)} · {file.type || 'video'}
                    </p>
                  </div>
                </div>
                {!uploading && (
                  <label
                    htmlFor="video-file-input"
                    className="cursor-pointer rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06] whitespace-nowrap"
                  >
                    Change File
                  </label>
                )}
              </div>
            )}
          </div>

          {/* Project Title */}
          <div className="space-y-2">
            <label htmlFor="project-title-input" className="block text-sm font-medium text-slate-200">
              Project Title
            </label>
            <input
              id="project-title-input"
              type="text"
              value={title}
              disabled={uploading}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Podcast Episode 14 — Founding Story"
              maxLength={120}
              className="w-full rounded-lg border border-white/[0.1] bg-[#12161F] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
          </div>

          {/* Real Upload Progress */}
          {uploading && (
            <div className="rounded-xl border border-white/[0.08] bg-[#12161F] p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">
                  {progress < 100
                    ? 'Uploading video to local storage...'
                    : 'Running FFprobe metadata extraction & generating thumbnail...'}
                </span>
                <span className="font-mono tabular-nums text-amber-400">{progress}%</span>
              </div>
              <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/[0.08] p-3.5 text-sm text-red-200"
            >
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={uploading}
              onClick={onCancel}
              className="rounded-lg border border-white/[0.1] px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/[0.06] transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!file || uploading || ffmpegMissing}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2 text-sm font-semibold text-[#0B0D11] hover:bg-amber-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {uploading ? (
                <span>Processing...</span>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Create Project</span>
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleYoutubeSubmit} className="space-y-6">
          {ytdlpMissing && (
            <div
              role="alert"
              className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-4 text-sm text-amber-200 space-y-1.5"
            >
              <p className="font-medium text-amber-100">yt-dlp is not detected on this server</p>
              <p className="text-xs text-amber-200/90 leading-relaxed">
                Install yt-dlp on Windows with{' '}
                <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-amber-100">
                  winget install yt-dlp.yt-dlp
                </code>{' '}
                (or set <code className="font-mono text-amber-100">YTDLP_PATH</code> in{' '}
                <code className="font-mono text-amber-100">.env</code>), then re-check in Settings.
              </p>
            </div>
          )}

          <div className="rounded-xl border border-white/[0.08] bg-[#12161F] p-6 space-y-5">
            <div className="space-y-2">
              <label htmlFor="youtube-url-input" className="block text-sm font-medium text-slate-200">
                YouTube Video URL
              </label>
              <input
                id="youtube-url-input"
                type="url"
                value={youtubeUrl}
                disabled={isBusy}
                onChange={(e) => {
                  setYoutubeUrl(e.target.value);
                  setError(null);
                }}
                placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
              />
              <p className="text-xs text-slate-400">
                Supports standard YouTube videos, Shorts, and completed live recordings. Extracted and saved locally as playable MP4 via{' '}
                <span className="font-mono text-slate-300">
                  {health?.ytdlp.available
                    ? `yt-dlp ${health.ytdlp.version}`
                    : 'yt-dlp (not detected)'}
                </span>
                .
              </p>
            </div>

            {loadingPreview && (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" aria-hidden="true" />
                <span>Checking video details...</span>
              </div>
            )}

            {preview && !loadingPreview && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 rounded-lg border border-white/[0.08] bg-[#0B0D11] p-3.5">
                <img
                  src={preview.thumbnailUrl}
                  alt={preview.title}
                  referrerPolicy="no-referrer"
                  className="h-20 w-36 shrink-0 rounded-md object-cover bg-black"
                />
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-slate-100 line-clamp-2">
                    {preview.title}
                  </p>
                  <p className="text-xs text-slate-400">
                    {preview.authorName} · <span className="font-mono">{preview.videoId}</span>
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="youtube-title-input" className="block text-sm font-medium text-slate-200">
                Project Title (optional)
              </label>
              <input
                id="youtube-title-input"
                type="text"
                value={youtubeTitle}
                disabled={isBusy}
                onChange={(e) => setYoutubeTitle(e.target.value)}
                placeholder="Auto-fills from the YouTube video title"
                maxLength={120}
                className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
              />
            </div>
          </div>

          {/* Live Download Progress */}
          {activeImportJob && activeImportJob.status !== 'failed' && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.05] p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-amber-200 font-medium">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" aria-hidden="true" />
                  <span>{activeImportJob.stepLabel}</span>
                </span>
                <span className="font-mono tabular-nums text-amber-400">
                  {activeImportJob.progress}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-300"
                  style={{ width: `${Math.max(4, activeImportJob.progress)}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/[0.08] p-3.5 text-sm text-red-200"
            >
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={onCancel}
              className="rounded-lg border border-white/[0.1] px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/[0.06] transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!youtubeUrl.trim() || isBusy || ffmpegMissing || ytdlpMissing}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2 text-sm font-semibold text-[#0B0D11] hover:bg-amber-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Importing...</span>
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  <span>Import from YouTube</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
