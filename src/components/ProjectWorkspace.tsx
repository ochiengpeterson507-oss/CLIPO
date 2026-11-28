import {
  AlertCircle,
  Archive,
  Check,
  Download,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AspectRatio,
  CaptionPresetId,
  Clip,
  ProcessingJob,
  Project,
  ReframeMode,
  SystemHealth,
} from '../../shared/types';
import { formatBytes, formatTimecode } from '../../shared/clipValidation';
import {
  createManualClip,
  deleteClip,
  fetchProjectDetail,
  patchClip,
  renderBatchClips,
  renderSingleClip,
  retryJob,
  triggerProjectAnalysis,
} from '../lib/api';

interface ProjectWorkspaceProps {
  projectId: string;
  refreshKey?: number;
  health: SystemHealth | null;
  onEditClip: (clip: Clip, project: Project) => void;
  onProjectUpdated: () => void;
  onProjectLoaded?: (project: Project) => void;
}

export function ProjectWorkspace({
  projectId,
  refreshKey = 0,
  health,
  onEditClip,
  onProjectUpdated,
  onProjectLoaded,
}: ProjectWorkspaceProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [jobs, setJobs] = useState<ProcessingJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'clips' | 'transcript'>('clips');
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [showManualForm, setShowManualForm] = useState(false);

  // Manual clip form state
  const [manualTitle, setManualTitle] = useState('');
  const [manualStart, setManualStart] = useState('0');
  const [manualEnd, setManualEnd] = useState('5');
  const [manualCaption, setManualCaption] = useState('');
  const [manualAspect, setManualAspect] = useState<AspectRatio>('9:16');
  const [manualReframe, setManualReframe] = useState<ReframeMode>('smart_crop');
  const [manualPreset, setManualPreset] = useState<CaptionPresetId>('bold_highlight');
  const [creatingClip, setCreatingClip] = useState(false);

  const loadDetail = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await fetchProjectDetail(projectId);
      setProject(data.project);
      setClips(data.clips);
      setJobs(data.jobs);
      onProjectLoaded?.(data.project);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail(refreshKey > 0);
  }, [projectId, refreshKey]);

  const hasActiveWork = useMemo(() => {
    const activeJobStates = new Set([
      'queued',
      'downloading',
      'analyzing',
      'transcribing',
      'discovering_clips',
      'generating_captions',
      'rendering',
    ]);
    return (
      jobs.some((j) => activeJobStates.has(j.status)) ||
      clips.some((c) => c.status === 'queued' || c.status === 'generating_captions' || c.status === 'rendering') ||
      (project !== null &&
        (project.status === 'downloading' ||
          project.status === 'analyzing' ||
          project.status === 'transcribing' ||
          project.status === 'discovering_clips'))
    );
  }, [jobs, clips, project]);

  useEffect(() => {
    if (!hasActiveWork) return;
    const timer = setInterval(() => {
      void loadDetail(true);
      onProjectUpdated();
    }, 1500);
    return () => clearInterval(timer);
  }, [hasActiveWork, projectId]);

  useEffect(() => {
    if (project && !showManualForm) {
      const suggestedEnd = Math.min(project.duration, Math.max(2, Math.min(30, project.duration)));
      setManualEnd(suggestedEnd.toFixed(1));
    }
  }, [project?.duration, showManualForm]);

  const handleAnalyze = async () => {
    if (!project) return;
    setActionError(null);
    try {
      await triggerProjectAnalysis(project.id);
      await loadDetail(true);
      onProjectUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to start AI analysis.');
    }
  };

  const handleCreateManualClip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;
    setCreatingClip(true);
    setActionError(null);
    try {
      await createManualClip(project.id, {
        title: manualTitle.trim() || `Clip ${manualStart}s–${manualEnd}s`,
        startSec: Number(manualStart),
        endSec: Number(manualEnd),
        transcriptText: manualCaption.trim(),
        aspectRatio: manualAspect,
        reframeMode: manualReframe,
        captionEnabled: true,
        captionPreset: manualPreset,
      });
      setManualTitle('');
      setManualCaption('');
      setShowManualForm(false);
      await loadDetail(true);
      onProjectUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create clip.');
    } finally {
      setCreatingClip(false);
    }
  };

  const handleToggleSelect = async (clip: Clip) => {
    try {
      await patchClip(clip.id, { selected: !clip.selected });
      setClips((prev) =>
        prev.map((c) => (c.id === clip.id ? { ...c, selected: !c.selected } : c))
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update selection.');
    }
  };

  const handleRenderClip = async (clipId: string) => {
    setActionError(null);
    try {
      await renderSingleClip(clipId);
      await loadDetail(true);
      onProjectUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to start render.');
    }
  };

  const handleBatchRender = async () => {
    if (!project) return;
    setActionError(null);
    try {
      await renderBatchClips(project.id);
      await loadDetail(true);
      onProjectUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Batch render failed.');
    }
  };

  const handleDeleteClip = async (clipId: string) => {
    setActionError(null);
    try {
      await deleteClip(clipId);
      await loadDetail(true);
      onProjectUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete clip.');
    }
  };

  const handleRetryLatestFailed = async (jobId: string) => {
    setActionError(null);
    try {
      await retryJob(jobId);
      await loadDetail(true);
      onProjectUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  const seekVideoTo = (seconds: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, seconds);
    void el.play().catch(() => {});
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-10 lg:px-8 space-y-6">
        <div className="h-8 w-64 rounded bg-white/[0.06] animate-pulse" />
        <div className="aspect-video max-h-[420px] rounded-xl bg-white/[0.04] animate-pulse" />
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="mx-auto max-w-4xl px-5 py-12 lg:px-8">
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/[0.08] p-6 text-sm text-red-200">
          {error || 'Project could not be found.'}
        </div>
      </div>
    );
  }

  const latestImportJob = jobs.find((j) => j.type === 'import_youtube');
  const isDownloading = project.status === 'downloading' || latestImportJob?.status === 'downloading';
  const latestAnalyzeJob = jobs.find((j) => j.type === 'analyze_video');
  const isAnalyzing =
    latestAnalyzeJob !== undefined &&
    ['queued', 'analyzing', 'transcribing', 'discovering_clips'].includes(latestAnalyzeJob.status);
  const selectedCount = clips.filter((c) => c.selected).length;
  const renderedCount = clips.filter((c) => c.status === 'completed' && c.outputUrl).length;

  const filteredTranscript = project.transcript.filter((seg) => {
    if (!transcriptQuery.trim()) return true;
    return seg.text.toLowerCase().includes(transcriptQuery.trim().toLowerCase());
  });

  return (
    <div className="mx-auto max-w-6xl px-5 py-7 lg:px-8 space-y-8">
      {/* Top Studio Split: Video Player + Metadata & AI Action */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 flex flex-col rounded-xl border border-white/[0.08] bg-[#10131A] overflow-hidden">
          <div className="relative bg-black aspect-video flex items-center justify-center">
            {isDownloading ? (
              <div className="p-8 text-center space-y-3 max-w-md">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-amber-400" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-100">
                  {latestImportJob?.stepLabel || 'Downloading video from YouTube...'}
                </p>
                <div className="h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${Math.max(5, latestImportJob?.progress ?? 5)}%` }}
                  />
                </div>
              </div>
            ) : project.storedFilename ? (
              playerError ? (
                <div role="alert" className="p-8 text-center space-y-2 max-w-md">
                  <p className="text-sm font-medium text-red-300">Video playback error</p>
                  <p className="text-xs text-red-200/80">{playerError}</p>
                  <button
                    type="button"
                    onClick={() => setPlayerError(null)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.14] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/[0.08]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reload Player</span>
                  </button>
                </div>
              ) : (
                <video
                  ref={videoRef}
                  src={project.videoUrl}
                  poster={project.thumbnailUrl ?? undefined}
                  controls
                  playsInline
                  preload="metadata"
                  onLoadedData={() => setPlayerError(null)}
                  onError={() =>
                    setPlayerError(
                      'The browser could not decode this video stream. Try reloading or re-importing the video.'
                    )
                  }
                  className="h-full w-full object-contain"
                />
              )
            ) : (
              <div className="p-8 text-center space-y-2 max-w-md">
                <p className="text-sm font-medium text-red-300">Video download incomplete</p>
                {project.errorMessage && (
                  <p className="text-xs text-red-200/80">{project.errorMessage}</p>
                )}
                {latestImportJob?.status === 'failed' && (
                  <button
                    type="button"
                    onClick={() => handleRetryLatestFailed(latestImportJob.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.14] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/[0.08]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry YouTube Download</span>
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-white/[0.07] text-xs font-mono tabular-nums text-slate-400">
            <span>
              {project.width > 0 ? `${project.width}×${project.height} · ${project.fps} fps · ${project.videoCodec}` : 'Waiting for video metadata'}
              {project.width > 0 ? (project.audioCodec ? ` / ${project.audioCodec}` : ' (no audio)') : ''}
            </span>
            <span>
              {formatTimecode(project.duration, true)} · {formatBytes(project.fileSize)}
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#12161F] p-5 space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight text-slate-50 leading-snug">
              {project.title}
            </h1>
            <p className="text-xs text-slate-400 truncate">
              {project.sourceUrl ? project.sourceUrl : project.originalFilename}
            </p>
          </div>

          {/* AI Analysis Panel */}
          <div className="space-y-3 border-t border-white/[0.07] pt-4">
            <div className="space-y-1">
              <h2 className="text-sm font-medium text-slate-100">AI Highlight Discovery</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Analyze spoken dialogue and visual framing with Gemini ({health?.geminiModel || 'gemini-4-hydrogen'}) to generate a timestamped transcript and ranked viral clip suggestions.
              </p>
            </div>

            {isAnalyzing && latestAnalyzeJob && (
              <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-amber-300 font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>{latestAnalyzeJob.stepLabel}</span>
                  </span>
                  <span className="font-mono tabular-nums text-amber-300">
                    {latestAnalyzeJob.progress}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${Math.max(8, latestAnalyzeJob.progress)}%` }}
                  />
                </div>
              </div>
            )}

            {latestAnalyzeJob?.status === 'failed' && !isAnalyzing && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/[0.08] p-3 space-y-2"
              >
                <p className="text-xs text-red-200">{latestAnalyzeJob.errorMessage}</p>
                <button
                  type="button"
                  onClick={() => handleRetryLatestFailed(latestAnalyzeJob.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-200 underline hover:text-white"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Retry Analysis</span>
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={isAnalyzing || isDownloading || !project.storedFilename}
              onClick={handleAnalyze}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-[#0B0D11] hover:bg-amber-400 transition-colors disabled:opacity-50"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing Video...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {project.transcript.length > 0 ? 'Re-Analyze with Gemini AI' : 'Analyze Video with Gemini AI'}
                  </span>
                </>
              )}
            </button>

            {health && !health.geminiConfigured && (
              <p className="text-xs text-slate-400">
                Server note: <span className="font-mono text-slate-300">GEMINI_API_KEY</span> is not set in the server environment yet. You can still add custom clip ranges manually and render with FFmpeg below.
              </p>
            )}
          </div>

          {/* Quick Export Summary */}
          <div className="flex items-center justify-between border-t border-white/[0.07] pt-4 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              {clips.length} {clips.length === 1 ? 'clip' : 'clips'} · {renderedCount} rendered
            </span>
            {renderedCount > 0 && (
              <a
                href={`/api/projects/${encodeURIComponent(project.id)}/export-zip`}
                download
                className="inline-flex items-center gap-1.5 font-medium text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download All (ZIP)</span>
              </a>
            )}
          </div>
        </div>
      </section>

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/[0.08] p-4 text-sm text-red-200"
        >
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Workspace Tabs + Toolbar */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
          <div role="tablist" aria-label="Project workspace views" className="flex items-center gap-1 rounded-lg bg-[#12161F] p-1 border border-white/[0.07] w-fit">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'clips'}
              onClick={() => setActiveTab('clips')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'clips'
                  ? 'bg-white/[0.1] text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Clips ({clips.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'transcript'}
              onClick={() => setActiveTab('transcript')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'transcript'
                  ? 'bg-white/[0.1] text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Transcript ({project.transcript.length})
            </button>
          </div>

          {activeTab === 'clips' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowManualForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#12161F] px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-white/[0.06] transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Manual Clip</span>
              </button>

              {selectedCount > 0 && (
                <button
                  type="button"
                  onClick={handleBatchRender}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.1] px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-white/[0.16] transition-colors whitespace-nowrap"
                >
                  <Scissors className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  <span>Render Selected ({selectedCount})</span>
                </button>
              )}

              {renderedCount > 0 && (
                <a
                  href={`/api/projects/${encodeURIComponent(project.id)}/export-zip`}
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                >
                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download ZIP ({renderedCount})</span>
                </a>
              )}
            </div>
          )}
        </div>

        {/* Manual Clip Creator Panel */}
        {activeTab === 'clips' && showManualForm && (
          <form
            onSubmit={handleCreateManualClip}
            className="rounded-xl border border-white/[0.1] bg-[#12161F] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Create Custom Clip Range</h3>
              <button
                type="button"
                onClick={() => {
                  const t = videoRef.current?.currentTime ?? 0;
                  setManualStart(t.toFixed(1));
                  setManualEnd(Math.min(project.duration, t + 15).toFixed(1));
                }}
                className="text-xs text-amber-400 hover:text-amber-300"
              >
                Use Current Playhead
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="manual-clip-title" className="block text-xs text-slate-400">
                  Clip Title
                </label>
                <input
                  id="manual-clip-title"
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="e.g., Opening Hook Highlight"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="manual-clip-start" className="block text-xs text-slate-400">
                  Start (seconds)
                </label>
                <input
                  id="manual-clip-start"
                  type="number"
                  step="0.1"
                  min={0}
                  max={project.duration}
                  required
                  value={manualStart}
                  onChange={(e) => setManualStart(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-sm tabular-nums text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="manual-clip-end" className="block text-xs text-slate-400">
                  End (seconds, max {project.duration.toFixed(1)})
                </label>
                <input
                  id="manual-clip-end"
                  type="number"
                  step="0.1"
                  min={0.5}
                  max={project.duration}
                  required
                  value={manualEnd}
                  onChange={(e) => setManualEnd(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-sm tabular-nums text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="manual-clip-aspect" className="block text-xs text-slate-400">
                  Aspect Ratio
                </label>
                <select
                  id="manual-clip-aspect"
                  value={manualAspect}
                  onChange={(e) => setManualAspect(e.target.value as AspectRatio)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="9:16">9:16 Vertical (1080×1920)</option>
                  <option value="1:1">1:1 Square (1080×1080)</option>
                  <option value="16:9">16:9 Landscape (1920×1080)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="manual-clip-reframe" className="block text-xs text-slate-400">
                  Reframing Mode
                </label>
                <select
                  id="manual-clip-reframe"
                  value={manualReframe}
                  onChange={(e) => setManualReframe(e.target.value as ReframeMode)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="smart_crop">Smart Speaker Crop</option>
                  <option value="split_screen">Two-Speaker Split Screen</option>
                  <option value="center_crop">Center Crop</option>
                  <option value="fit_blur">Fit with Blurred Background</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="manual-clip-preset" className="block text-xs text-slate-400">
                  Caption Style
                </label>
                <select
                  id="manual-clip-preset"
                  value={manualPreset}
                  onChange={(e) => setManualPreset(e.target.value as CaptionPresetId)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="clean">Clean Subtitles</option>
                  <option value="bold_highlight">Bold Highlighted Keywords</option>
                  <option value="viral_large">Large Viral Captions</option>
                  <option value="minimal_pro">Minimal Professional</option>
                  <option value="custom">Custom Style</option>
                </select>
              </div>

              <div className="sm:col-span-2 lg:col-span-4 space-y-1.5">
                <label htmlFor="manual-clip-caption" className="block text-xs text-slate-400">
                  Caption Text (optional — auto-fills from AI transcript if available)
                </label>
                <textarea
                  id="manual-clip-caption"
                  rows={2}
                  value={manualCaption}
                  onChange={(e) => setManualCaption(e.target.value)}
                  placeholder="Enter spoken lines to burn into the rendered clip..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowManualForm(false)}
                className="rounded-lg border border-white/[0.1] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingClip}
                className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-amber-400 disabled:opacity-50"
              >
                {creatingClip ? 'Adding...' : 'Add Clip Range'}
              </button>
            </div>
          </form>
        )}

        {/* Clips List */}
        {activeTab === 'clips' && (
          clips.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#12161F]/50 px-6 py-12 text-center space-y-3">
              <p className="text-sm font-medium text-slate-200">No clips in this project yet</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Click &ldquo;Analyze Video with Gemini AI&rdquo; to discover high-engagement highlights automatically, or click &ldquo;Add Manual Clip&rdquo; to cut and caption any timestamp range with FFmpeg.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.07] bg-[#12161F]">
              {clips.map((clip) => {
                const isRendering =
                  clip.status === 'queued' ||
                  clip.status === 'generating_captions' ||
                  clip.status === 'rendering';
                const isCompleted = clip.status === 'completed' && clip.outputUrl;

                return (
                  <div key={clip.id} className="p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-5">
                    <div className="flex items-start gap-4 min-w-0 flex-1">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={clip.selected}
                        aria-label={`Select clip ${clip.title}`}
                        onClick={() => handleToggleSelect(clip)}
                        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                          clip.selected
                            ? 'border-amber-500 bg-amber-500 text-[#0B0D11]'
                            : 'border-white/[0.2] bg-transparent text-transparent hover:border-white/[0.4]'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <h3 className="text-base font-semibold text-slate-100">{clip.title}</h3>
                          {clip.engagementScore !== null && (
                            <span className="font-mono text-xs font-semibold tabular-nums text-amber-400">
                              Score {clip.engagementScore}/100
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                          <button
                            type="button"
                            onClick={() => seekVideoTo(clip.startSec)}
                            className="inline-flex items-center gap-1 text-slate-200 hover:text-amber-400 transition-colors"
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {formatTimecode(clip.startSec, true)} – {formatTimecode(clip.endSec, true)}
                            </span>
                          </button>
                          <span aria-hidden="true">·</span>
                          <span>{clip.duration.toFixed(1)}s</span>
                          <span aria-hidden="true">·</span>
                          <span>{clip.aspectRatio}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">{clip.category}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-sans ${
                              clip.status === 'completed'
                                ? 'text-emerald-400'
                                : clip.status === 'failed'
                                  ? 'text-red-400'
                                  : isRendering
                                    ? 'text-amber-400'
                                    : 'text-slate-400'
                            }`}
                          >
                            {isRendering
                              ? `Rendering ${clip.progress}%`
                              : clip.status === 'completed'
                                ? 'Rendered'
                                : clip.status === 'failed'
                                  ? 'Render Failed'
                                  : 'Not Rendered'}
                          </span>
                        </div>

                        {clip.hook && (
                          <p className="text-sm text-slate-300">
                            <span className="text-slate-500">Hook: </span>
                            {clip.hook}
                          </p>
                        )}

                        {clip.reason && clip.source === 'ai' && (
                          <p className="text-xs text-slate-400 leading-relaxed">{clip.reason}</p>
                        )}

                        {clip.transcriptText && (
                          <p className="text-xs text-slate-500 line-clamp-2 italic">
                            &ldquo;{clip.transcriptText}&rdquo;
                          </p>
                        )}

                        {isRendering && (
                          <div className="max-w-sm pt-1">
                            <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full bg-amber-500 transition-all duration-300"
                                style={{ width: `${Math.max(8, clip.progress)}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {clip.status === 'failed' && clip.errorMessage && (
                          <p className="text-xs text-red-400">{clip.errorMessage}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 pl-9 lg:pl-0">
                      <button
                        type="button"
                        onClick={() => onEditClip(clip, project)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit & Preview</span>
                      </button>

                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => handleRenderClip(clip.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-amber-400 transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        {isRendering ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isCompleted ? 'Regenerate' : 'Render Clip'}</span>
                      </button>

                      {isCompleted && clip.downloadUrl && (
                        <a
                          href={clip.downloadUrl}
                          download
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/[0.14] transition-colors whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>MP4</span>
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeleteClip(clip.id)}
                        aria-label={`Delete clip ${clip.title}`}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/10 hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}

        {/* Transcript Tab */}
        {activeTab === 'transcript' && (
          <div className="space-y-4">
            {project.transcript.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#12161F]/50 px-6 py-12 text-center space-y-2">
                <p className="text-sm font-medium text-slate-200">No transcript generated yet</p>
                <p className="text-xs text-slate-400">
                  Run &ldquo;Analyze Video with Gemini AI&rdquo; to transcribe spoken dialogue with accurate timestamps.
                </p>
              </div>
            ) : (
              <>
                <input
                  type="search"
                  value={transcriptQuery}
                  onChange={(e) => setTranscriptQuery(e.target.value)}
                  placeholder="Search transcript text..."
                  aria-label="Search transcript"
                  className="w-full max-w-md rounded-lg border border-white/[0.1] bg-[#12161F] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                />
                <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#12161F] max-h-[520px] overflow-y-auto">
                  {filteredTranscript.map((seg) => (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => seekVideoTo(seg.startSec)}
                      className="flex w-full items-start gap-4 p-4 text-left hover:bg-white/[0.03] transition-colors"
                    >
                      <span className="font-mono text-xs tabular-nums text-amber-400 shrink-0 pt-0.5 w-24">
                        {formatTimecode(seg.startSec, true)}
                      </span>
                      <div className="space-y-0.5 min-w-0">
                        {seg.speaker && (
                          <p className="text-xs font-medium text-slate-400">{seg.speaker}</p>
                        )}
                        <p className="text-sm text-slate-200 leading-relaxed">{seg.text}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
