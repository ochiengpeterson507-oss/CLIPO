import {
  AlertTriangle,
  ArrowRight,
  Download,
  Film,
  Play,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type { Clip, ProcessingJob, Project, SystemHealth } from '../../shared/types';
import { formatBytes, formatTimecode } from '../../shared/clipValidation';

interface DashboardViewProps {
  health: SystemHealth | null;
  projects: Project[];
  clips: Clip[];
  jobs: ProcessingJob[];
  onUploadClick: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenClipEditor: (clip: Clip) => void;
  onViewAllProjects: () => void;
  onViewAllClips: () => void;
  onRetryJob: (jobId: string) => void;
  onOpenSettings: () => void;
}

function statusLabel(status: string): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'uploading':
      return 'Uploading';
    case 'downloading':
      return 'Downloading';
    case 'uploaded':
      return 'Ready';
    case 'analyzing':
      return 'Analyzing';
    case 'transcribing':
      return 'Transcribing';
    case 'discovering_clips':
      return 'Discovering Clips';
    case 'generating_captions':
      return 'Generating Captions';
    case 'rendering':
      return 'Rendering';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    default:
      return status;
  }
}

export function DashboardView({
  health,
  projects,
  clips,
  jobs,
  onUploadClick,
  onOpenProject,
  onOpenClipEditor,
  onViewAllProjects,
  onViewAllClips,
  onRetryJob,
  onOpenSettings,
}: DashboardViewProps) {
  const renderedClips = clips.filter((c) => c.status === 'completed' && c.outputUrl);
  const visibleJobs = jobs.filter(
    (j) =>
      j.status === 'queued' ||
      j.status === 'downloading' ||
      j.status === 'analyzing' ||
      j.status === 'transcribing' ||
      j.status === 'discovering_clips' ||
      j.status === 'generating_captions' ||
      j.status === 'rendering' ||
      j.status === 'failed'
  ).slice(0, 6);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 lg:px-8 space-y-10">
      {/* FFmpeg Missing Critical Alert */}
      {health && !health.ffmpeg.available && (
        <section
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/[0.08] p-5 space-y-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-red-200">
                FFmpeg / FFprobe not detected on this computer
              </h2>
              <p className="text-sm text-red-200/80">
                {health.ffmpeg.error ||
                  'Local video probing, vertical reframing, and clip rendering require FFmpeg and FFprobe.'}
              </p>
            </div>
          </div>
          <ol className="list-decimal list-inside space-y-1 text-xs text-red-100/85 pl-8">
            {health.ffmpeg.windowsInstallGuide.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </section>
      )}

      {/* Primary Studio Header */}
      <section className="pb-6 border-b border-white/[0.07]">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-50">
            Personal Video Studio
          </h1>
          <p className="text-sm text-slate-400 max-w-xl">
            Upload long-form recordings, discover standout moments with Gemini, reframe to 9:16 with burned-in captions, and export locally via FFmpeg.
          </p>
        </div>
      </section>

      {/* 4-Column Metrics Strip */}
      <section aria-label="Workspace metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-white/[0.07] border border-white/[0.07] rounded-xl overflow-hidden">
        <div className="bg-[#12161F] p-4 sm:p-5 space-y-1">
          <p className="text-xs text-slate-400">Saved Projects</p>
          <p className="font-mono text-lg sm:text-2xl font-semibold tabular-nums text-slate-50 whitespace-nowrap">
            {health?.storage.projectCount ?? projects.length}
          </p>
          <p className="text-xs text-slate-500">Original videos preserved</p>
        </div>

        <div className="bg-[#12161F] p-4 sm:p-5 space-y-1">
          <p className="text-xs text-slate-400">Rendered Clips</p>
          <p className="font-mono text-lg sm:text-2xl font-semibold tabular-nums text-slate-50 whitespace-nowrap">
            {health?.storage.renderedClipCount ?? renderedClips.length}
          </p>
          <p className="text-xs text-slate-500">
            {(health?.storage.clipCount ?? clips.length) === 1
              ? '1 total clip range'
              : `${health?.storage.clipCount ?? clips.length} total clip ranges`}
          </p>
        </div>

        <div className="bg-[#12161F] p-4 sm:p-5 space-y-1">
          <p className="text-xs text-slate-400">Processing Engine</p>
          <p className="font-mono text-lg sm:text-2xl font-semibold tabular-nums text-slate-50 whitespace-nowrap">
            {health ? (health.ffmpeg.available ? 'FFmpeg Ready' : 'Missing') : 'Checking...'}
          </p>
          <p className="text-xs text-slate-500">
            {health?.activeJobs
              ? `${health.activeJobs} active job${health.activeJobs === 1 ? '' : 's'}`
              : health?.geminiConfigured
                ? 'Gemini API connected'
                : 'Gemini key not set'}
          </p>
        </div>

        <div className="bg-[#12161F] p-4 sm:p-5 space-y-1">
          <p className="text-xs text-slate-400">Local Storage Used</p>
          <p className="font-mono text-lg sm:text-2xl font-semibold tabular-nums text-slate-50 whitespace-nowrap">
            {health ? formatBytes(health.storage.totalBytes) : '0 B'}
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-xs text-amber-400 hover:text-amber-300 transition-colors focus-visible:outline-none focus-visible:underline"
          >
            Manage storage
          </button>
        </div>
      </section>

      {/* Processing Queue (only rendered when active or failed jobs exist) */}
      {visibleJobs.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-100">Processing Queue</h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {visibleJobs.length} recent job(s)
            </span>
          </div>

          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#12161F]">
            {visibleJobs.map((job) => {
              const isFailed = job.status === 'failed';
              return (
                <div key={job.id} className="p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-medium text-slate-100 truncate">
                        {job.clipTitle || job.projectTitle || 'Processing job'}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span
                        className={`text-xs font-medium ${
                          isFailed ? 'text-red-400' : 'text-amber-400'
                        }`}
                      >
                        {statusLabel(job.status)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      {isFailed ? job.errorMessage || job.stepLabel : job.stepLabel}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {!isFailed && (
                      <div className="flex items-center gap-2.5 w-36">
                        <div className="h-1.5 flex-1 rounded-full bg-white/[0.08] overflow-hidden">
                          <div
                            className="h-full bg-amber-500 transition-all duration-300"
                            style={{ width: `${Math.max(5, job.progress)}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs tabular-nums text-slate-300 w-9 text-right">
                          {job.progress}%
                        </span>
                      </div>
                    )}
                    {isFailed && (
                      <button
                        type="button"
                        onClick={() => onRetryJob(job.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition-colors"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Projects */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100">Recent Projects</h2>
          {projects.length > 0 && (
            <button
              type="button"
              onClick={onViewAllProjects}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors"
            >
              <span>View all projects</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#12161F]/60 px-6 py-12 text-center space-y-4">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-white/[0.05] text-slate-400">
              <Film className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-100">No video projects yet</h3>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                Upload your first MP4, MOV, MKV, or WebM video to inspect metadata, run AI clip discovery, and render vertical captioned clips.
              </p>
            </div>
            <button
              type="button"
              onClick={onUploadClick}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.14] bg-white/[0.06] px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-white/[0.12] transition-colors"
            >
              <Upload className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Upload Your First Video</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {projects.slice(0, 6).map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => onOpenProject(project.id)}
                className="group text-left rounded-xl border border-white/[0.07] bg-[#12161F] overflow-hidden transition-colors hover:border-white/[0.18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <div className="relative aspect-video bg-[#0B0D11] overflow-hidden">
                  {project.thumbnailUrl ? (
                    <img
                      src={project.thumbnailUrl}
                      alt={project.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-600">
                      <Film className="h-8 w-8" aria-hidden="true" />
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-3 py-2 flex items-center justify-between text-xs font-mono tabular-nums text-slate-200">
                    <span>{formatTimecode(project.duration)}</span>
                    <span>
                      {project.width}×{project.height}
                    </span>
                  </div>
                </div>

                <div className="p-4 space-y-1.5">
                  <h3 className="text-sm font-semibold text-slate-100 truncate group-hover:text-amber-400 transition-colors">
                    {project.title}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                    <span>{formatBytes(project.fileSize)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {project.clipCount} {project.clipCount === 1 ? 'clip' : 'clips'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        project.status === 'failed'
                          ? 'text-red-400'
                          : project.status === 'completed'
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                      }
                    >
                      {statusLabel(project.status)}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Recent Generated Clips */}
      {renderedClips.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-100">Recently Rendered Clips</h2>
            <button
              type="button"
              onClick={onViewAllClips}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors"
            >
              <span>All generated clips</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#12161F]">
            {renderedClips.slice(0, 5).map((clip) => (
              <div
                key={clip.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenClipEditor(clip)}
                    aria-label={`Preview ${clip.title}`}
                    className="relative h-14 w-10 shrink-0 rounded-md bg-[#0B0D11] overflow-hidden border border-white/[0.08] flex items-center justify-center"
                  >
                    {clip.thumbnailUrl ? (
                      <img
                        src={clip.thumbnailUrl}
                        alt={clip.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Play className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    )}
                  </button>
                  <div className="min-w-0 space-y-0.5">
                    <h3 className="text-sm font-medium text-slate-100 truncate">{clip.title}</h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                      <span>{clip.aspectRatio}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimecode(clip.duration, true)}</span>
                      {clip.outputSize && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(clip.outputSize)}</span>
                        </>
                      )}
                      {clip.projectTitle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans text-slate-500 truncate max-w-[180px]">
                            {clip.projectTitle}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenClipEditor(clip)}
                    className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                  >
                    Preview & Edit
                  </button>
                  {clip.downloadUrl && (
                    <a
                      href={clip.downloadUrl}
                      download
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/[0.14] transition-colors whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>MP4</span>
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
