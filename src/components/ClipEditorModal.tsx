import {
  AlertCircle,
  Download,
  Loader2,
  Save,
  Scissors,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AspectRatio,
  CaptionPosition,
  CaptionPresetId,
  CaptionStyleConfig,
  Clip,
  OutputQuality,
  Project,
  ReframeMode,
} from '../../shared/types';
import {
  AVAILABLE_CAPTION_FONTS,
  DEFAULT_CAPTION_PRESETS,
  formatTimecode,
} from '../../shared/clipValidation';
import { patchClip, renderSingleClip } from '../lib/api';

interface ClipEditorModalProps {
  clip: Clip;
  project: Project | null;
  onClose: () => void;
  onSaved: (updated: Clip) => void;
}

const PRESET_LABELS: Array<{ id: CaptionPresetId; name: string }> = [
  { id: 'clean', name: 'Clean' },
  { id: 'bold_highlight', name: 'Bold Keywords' },
  { id: 'viral_large', name: 'Viral Large' },
  { id: 'minimal_pro', name: 'Minimal Pro' },
  { id: 'custom', name: 'Custom' },
];

export function ClipEditorModal({
  clip,
  project,
  onClose,
  onSaved,
}: ClipEditorModalProps) {
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const [previewMode, setPreviewMode] = useState<'rendered' | 'source'>(
    clip.status === 'completed' && clip.outputUrl ? 'rendered' : 'source'
  );

  const [title, setTitle] = useState(clip.title);
  const [startSec, setStartSec] = useState(clip.startSec);
  const [endSec, setEndSec] = useState(clip.endSec);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(clip.aspectRatio);
  const [reframeMode, setReframeMode] = useState<ReframeMode>(clip.reframeMode);
  const [focalX, setFocalX] = useState(clip.focalX);
  const [quality, setQuality] = useState<OutputQuality>(clip.quality);
  const [captionEnabled, setCaptionEnabled] = useState(clip.captionEnabled);
  const [captionConfig, setCaptionConfig] = useState<CaptionStyleConfig>(clip.captionConfig);
  const [transcriptText, setTranscriptText] = useState(
    clip.segments.length > 0
      ? clip.segments.map((s) => s.text).join('\n')
      : clip.transcriptText
  );

  const [saving, setSaving] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const maxDuration = project?.duration ?? Math.max(endSec, 60);

  useEffect(() => {
    const el = sourceVideoRef.current;
    if (!el || previewMode !== 'source') return;
    if (el.currentTime < startSec || el.currentTime > endSec) {
      el.currentTime = startSec;
    }
  }, [startSec, endSec, previewMode]);

  const handlePresetChange = (preset: CaptionPresetId) => {
    setCaptionConfig({ ...DEFAULT_CAPTION_PRESETS[preset] });
  };

  const handleSave = async (triggerRender: boolean) => {
    setError(null);
    setSavedMessage(null);
    if (endSec <= startSec + 0.4) {
      setError('End time must be at least 0.5 seconds after start time.');
      return;
    }

    if (triggerRender) setRendering(true);
    else setSaving(true);

    try {
      const updated = await patchClip(clip.id, {
        title: title.trim() || clip.title,
        startSec,
        endSec,
        aspectRatio,
        reframeMode,
        focalX,
        quality,
        captionEnabled,
        captionPreset: captionConfig.preset,
        captionConfig,
        transcriptText,
      });

      if (triggerRender) {
        await renderSingleClip(updated.id);
        onSaved({ ...updated, status: 'queued', progress: 0 });
        onClose();
      } else {
        onSaved(updated);
        setSavedMessage('Changes saved.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save clip.');
    } finally {
      setSaving(false);
      setRendering(false);
    }
  };

  const sampleCaptionWords = (
    transcriptText.split(/\r?\n/)[0]?.trim() ||
    clip.openingText ||
    'Live caption style preview'
  )
    .split(/\s+/)
    .slice(0, captionConfig.maxWordsPerLine);

  const stageAspectClass =
    aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-[540px]'
      : aspectRatio === '1:1'
        ? 'aspect-square max-h-[460px]'
        : 'aspect-video w-full';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit clip ${clip.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-3 sm:p-6"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-2xl border border-white/[0.1] bg-[#10131A] overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-100 truncate">
              Clip Editor — {title || clip.title}
            </h2>
            <p className="text-xs font-mono tabular-nums text-slate-400">
              {formatTimecode(startSec, true)} – {formatTimecode(endSec, true)} ·{' '}
              {Math.max(0, endSec - startSec).toFixed(1)}s · {aspectRatio}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close clip editor"
            className="rounded-lg p-2 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: Left Stage + Right Inspector */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Preview Stage */}
          <div className="lg:col-span-5 flex flex-col items-center justify-between bg-[#080A0E] p-6 border-b lg:border-b-0 lg:border-r border-white/[0.07] gap-5">
            {clip.status === 'completed' && clip.outputUrl && (
              <div className="flex items-center gap-1 rounded-lg bg-[#12161F] p-1 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setPreviewMode('rendered')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    previewMode === 'rendered'
                      ? 'bg-white/[0.1] text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Rendered MP4
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('source')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    previewMode === 'source'
                      ? 'bg-white/[0.1] text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Source & Style Preview
                </button>
              </div>
            )}

            <div className="flex flex-1 items-center justify-center w-full">
              {previewMode === 'rendered' && clip.outputUrl ? (
                <div className={`relative overflow-hidden rounded-xl border border-white/[0.1] bg-black ${stageAspectClass}`}>
                  <video
                    key={clip.outputUrl}
                    src={clip.outputUrl}
                    poster={clip.thumbnailUrl ?? undefined}
                    preload="metadata"
                    controls
                    playsInline
                    className="h-full w-full object-contain"
                  />
                </div>
              ) : (
                <div
                  className={`relative overflow-hidden rounded-xl border border-white/[0.12] bg-black ${stageAspectClass}`}
                >
                  {project ? (
                    <video
                      ref={sourceVideoRef}
                      src={project.videoUrl}
                      controls
                      playsInline
                      onTimeUpdate={(e) => {
                        const vid = e.currentTarget;
                        if (vid.currentTime >= endSec) {
                          vid.currentTime = startSec;
                          vid.pause();
                        }
                      }}
                      style={{
                        objectPosition: `${Math.round(focalX * 100)}% 50%`,
                      }}
                      className={`h-full w-full ${
                        reframeMode === 'fit_blur' ? 'object-contain' : 'object-cover'
                      }`}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-slate-500 p-4 text-center">
                      Source video preview unavailable.
                    </div>
                  )}

                  {/* Live Caption Style Overlay Preview */}
                  {captionEnabled && (
                    <div
                      className={`pointer-events-none absolute inset-x-3 flex justify-center text-center ${
                        captionConfig.position === 'top'
                          ? 'top-6'
                          : captionConfig.position === 'middle'
                            ? 'top-1/2 -translate-y-1/2'
                            : 'bottom-12'
                      }`}
                    >
                      <p
                        style={{
                          fontSize: `${Math.max(12, Math.round(captionConfig.fontSize * 0.34))}px`,
                          fontWeight: captionConfig.bold ? 700 : 500,
                          color: captionConfig.textColor,
                          textTransform: captionConfig.uppercase ? 'uppercase' : 'none',
                          backgroundColor:
                            captionConfig.backgroundStyle === 'box'
                              ? 'rgba(11, 13, 17, 0.78)'
                              : 'transparent',
                          textShadow:
                            captionConfig.backgroundStyle === 'outline'
                              ? '0 2px 6px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,1)'
                              : 'none',
                        }}
                        className="rounded px-2.5 py-1 leading-tight"
                      >
                        {sampleCaptionWords.map((word, idx) => (
                          <span
                            key={`${word}-${idx}`}
                            style={{
                              color:
                                idx === 1 &&
                                (captionConfig.preset === 'bold_highlight' ||
                                  captionConfig.preset === 'viral_large' ||
                                  captionConfig.preset === 'custom')
                                  ? captionConfig.highlightColor
                                  : captionConfig.textColor,
                            }}
                          >
                            {idx > 0 ? ' ' : ''}
                            {word}
                          </span>
                        ))}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {previewMode === 'source' && project && (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    const t = sourceVideoRef.current?.currentTime ?? startSec;
                    setStartSec(Math.min(endSec - 0.5, Math.round(t * 10) / 10));
                  }}
                  className="rounded-md border border-white/[0.1] px-2.5 py-1 text-slate-300 hover:bg-white/[0.06]"
                >
                  Set Start to Playhead
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const t = sourceVideoRef.current?.currentTime ?? endSec;
                    setEndSec(Math.max(startSec + 0.5, Math.round(t * 10) / 10));
                  }}
                  className="rounded-md border border-white/[0.1] px-2.5 py-1 text-slate-300 hover:bg-white/[0.06]"
                >
                  Set End to Playhead
                </button>
              </div>
            )}
          </div>

          {/* Right Inspector Controls */}
          <div className="lg:col-span-7 p-5 space-y-5">
            {/* Title & Trim */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-300">Trim & Timing</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-3 space-y-1.5">
                  <label htmlFor="editor-clip-title" className="block text-xs text-slate-400">
                    Clip Title
                  </label>
                  <input
                    id="editor-clip-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="editor-start-sec" className="block text-xs text-slate-400">
                    Start (sec)
                  </label>
                  <input
                    id="editor-start-sec"
                    type="number"
                    step="0.1"
                    min={0}
                    max={maxDuration}
                    value={startSec}
                    onChange={(e) => setStartSec(Number(e.target.value))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-sm tabular-nums text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="editor-end-sec" className="block text-xs text-slate-400">
                    End (sec)
                  </label>
                  <input
                    id="editor-end-sec"
                    type="number"
                    step="0.1"
                    min={0.5}
                    max={maxDuration}
                    value={endSec}
                    onChange={(e) => setEndSec(Number(e.target.value))}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-sm tabular-nums text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs text-slate-400">Clip Duration</span>
                  <div className="rounded-lg border border-white/[0.06] bg-[#161B26] px-3 py-2 font-mono text-sm tabular-nums text-amber-400">
                    {Math.max(0, endSec - startSec).toFixed(1)}s
                  </div>
                </div>
              </div>
            </div>

            {/* Aspect Ratio & Reframing */}
            <div className="space-y-3 border-t border-white/[0.07] pt-4">
              <h3 className="text-xs font-semibold text-slate-300">Aspect Ratio & Reframing</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="editor-aspect" className="block text-xs text-slate-400">
                    Aspect Ratio
                  </label>
                  <select
                    id="editor-aspect"
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="9:16">9:16 Vertical</option>
                    <option value="1:1">1:1 Square</option>
                    <option value="16:9">16:9 Landscape</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="editor-reframe" className="block text-xs text-slate-400">
                    Reframe Mode
                  </label>
                  <select
                    id="editor-reframe"
                    value={reframeMode}
                    onChange={(e) => setReframeMode(e.target.value as ReframeMode)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="smart_crop">Smart Speaker Crop</option>
                    <option value="split_screen">Two-Speaker Split</option>
                    <option value="center_crop">Center Crop</option>
                    <option value="fit_blur">Fit + Blur Background</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="editor-quality" className="block text-xs text-slate-400">
                    Export Quality
                  </label>
                  <select
                    id="editor-quality"
                    value={quality}
                    onChange={(e) => setQuality(e.target.value as OutputQuality)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="high">High (CRF 18)</option>
                    <option value="balanced">Balanced (CRF 22)</option>
                    <option value="fast">Fast (CRF 26)</option>
                  </select>
                </div>
              </div>

              {reframeMode === 'smart_crop' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="editor-focal-x" className="text-slate-400">
                      Horizontal Speaker Focus
                    </label>
                    <span className="font-mono tabular-nums text-slate-300">
                      {Math.round(focalX * 100)}%
                    </span>
                  </div>
                  <input
                    id="editor-focal-x"
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={focalX}
                    onChange={(e) => setFocalX(Number(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>
              )}
            </div>

            {/* Captions & Presets */}
            <div className="space-y-3 border-t border-white/[0.07] pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-300">Subtitles & Caption Style</h3>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={captionEnabled}
                    onChange={(e) => setCaptionEnabled(e.target.checked)}
                    className="rounded border-white/[0.2] bg-[#0B0D11] accent-amber-500"
                  />
                  <span>Burn captions into MP4</span>
                </label>
              </div>

              {captionEnabled && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_LABELS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handlePresetChange(p.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          captionConfig.preset === p.id
                            ? 'bg-amber-500 text-[#0B0D11]'
                            : 'border border-white/[0.1] bg-[#0B0D11] text-slate-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                    <div className="space-y-1">
                      <label htmlFor="caption-font" className="block text-xs text-slate-400">
                        Font
                      </label>
                      <select
                        id="caption-font"
                        value={captionConfig.fontFamily}
                        onChange={(e) =>
                          setCaptionConfig((c) => ({ ...c, fontFamily: e.target.value }))
                        }
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 text-xs text-slate-100"
                      >
                        {AVAILABLE_CAPTION_FONTS.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="caption-size" className="block text-xs text-slate-400">
                        Font Size ({captionConfig.fontSize}px)
                      </label>
                      <input
                        id="caption-size"
                        type="number"
                        min={24}
                        max={120}
                        value={captionConfig.fontSize}
                        onChange={(e) =>
                          setCaptionConfig((c) => ({
                            ...c,
                            fontSize: Math.max(24, Math.min(120, Number(e.target.value) || 54)),
                          }))
                        }
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-100"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="caption-position" className="block text-xs text-slate-400">
                        Position
                      </label>
                      <select
                        id="caption-position"
                        value={captionConfig.position}
                        onChange={(e) =>
                          setCaptionConfig((c) => ({
                            ...c,
                            position: e.target.value as CaptionPosition,
                          }))
                        }
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 text-xs text-slate-100"
                      >
                        <option value="bottom">Bottom</option>
                        <option value="middle">Middle</option>
                        <option value="top">Top</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="caption-text-color" className="block text-xs text-slate-400">
                        Text Color
                      </label>
                      <input
                        id="caption-text-color"
                        type="color"
                        value={captionConfig.textColor}
                        onChange={(e) =>
                          setCaptionConfig((c) => ({ ...c, textColor: e.target.value }))
                        }
                        className="h-8 w-full cursor-pointer rounded border border-white/[0.1] bg-[#0B0D11] p-0.5"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="caption-highlight-color" className="block text-xs text-slate-400">
                        Highlight Color
                      </label>
                      <input
                        id="caption-highlight-color"
                        type="color"
                        value={captionConfig.highlightColor}
                        onChange={(e) =>
                          setCaptionConfig((c) => ({ ...c, highlightColor: e.target.value }))
                        }
                        className="h-8 w-full cursor-pointer rounded border border-white/[0.1] bg-[#0B0D11] p-0.5"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="caption-bg-style" className="block text-xs text-slate-400">
                        Outline / Box
                      </label>
                      <select
                        id="caption-bg-style"
                        value={captionConfig.backgroundStyle}
                        onChange={(e) =>
                          setCaptionConfig((c) => ({
                            ...c,
                            backgroundStyle: e.target.value as CaptionStyleConfig['backgroundStyle'],
                          }))
                        }
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 text-xs text-slate-100"
                      >
                        <option value="outline">Dark Outline</option>
                        <option value="box">Subtle Dark Box</option>
                        <option value="none">No Background</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="editor-transcript" className="block text-xs text-slate-400">
                      Caption Lines (one line per subtitle phrase)
                    </label>
                    <textarea
                      id="editor-transcript"
                      rows={3}
                      value={transcriptText}
                      onChange={(e) => setTranscriptText(e.target.value)}
                      placeholder="Type or refine spoken captions here..."
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/[0.08] p-3 text-xs text-red-200"
              >
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {savedMessage && (
              <p className="text-xs text-emerald-400">{savedMessage}</p>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#12161F] px-6 py-4">
          <div>
            {clip.status === 'completed' && clip.downloadUrl && (
              <a
                href={clip.downloadUrl}
                download
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition-colors"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download Current MP4</span>
              </a>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving || rendering}
              onClick={() => handleSave(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition-colors disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>

            <button
              type="button"
              disabled={saving || rendering}
              onClick={() => handleSave(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-amber-400 transition-colors disabled:opacity-50"
            >
              {rendering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {clip.status === 'completed' ? 'Save & Regenerate Clip' : 'Save & Render Clip'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
