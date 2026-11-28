import { CheckCircle2, HardDrive, RefreshCw, Save, Trash2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AppSettings,
  AspectRatio,
  CaptionPresetId,
  OutputQuality,
  ReframeMode,
  SystemHealth,
} from '../../shared/types';
import { formatBytes } from '../../shared/clipValidation';
import { cleanupStorage, fetchHealth, fetchSettings, updateSettings } from '../lib/api';

interface SettingsViewProps {
  health: SystemHealth | null;
  onRefreshHealth: () => Promise<void>;
}

export function SettingsView({ health, onRefreshHealth }: SettingsViewProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState(false);

  useEffect(() => {
    void fetchSettings().then(setSettings);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      const updated = await updateSettings(settings);
      setSettings(updated);
      setSavedNotice('Default processing preferences saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleCleanup = async () => {
    setCleaning(true);
    setCleanupNotice(null);
    try {
      const res = await cleanupStorage();
      await onRefreshHealth();
      setCleanupNotice(
        res.removedFiles > 0
          ? `Removed ${res.removedFiles} temporary subtitle/export cache file(s).`
          : 'Temporary cache folders are already clean.'
      );
    } finally {
      setCleaning(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 lg:px-8 space-y-10">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50">Settings & Diagnostics</h1>
        <p className="text-sm text-slate-400">
          Inspect local FFmpeg/FFprobe availability, configure default export settings, and manage disk usage.
        </p>
      </div>

      {/* Environment & Runtime Diagnostics */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-100">Local Runtime Diagnostics</h2>
          <button
            type="button"
            disabled={rechecking}
            onClick={async () => {
              setRechecking(true);
              try {
                await fetchHealth(true);
                await onRefreshHealth();
              } finally {
                setRechecking(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06] transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${rechecking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{rechecking ? 'Checking...' : 'Re-check Tools'}</span>
          </button>
        </div>

        <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.07] bg-[#12161F]">
          <div className="p-4 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-100">FFmpeg & FFprobe</p>
              <p className="text-xs font-mono text-slate-400 break-all">
                {health?.ffmpeg.available
                  ? health.ffmpeg.ffmpegVersion
                  : health?.ffmpeg.error || 'Not detected'}
              </p>
              {health?.ffmpeg.available && (
                <p className="text-xs text-slate-500">
                  Binary: <span className="font-mono text-slate-400">{health.ffmpeg.ffmpegPath}</span> · Subtitle burn-in (libass):{' '}
                  <span className="text-slate-300">
                    {health.ffmpeg.hasLibass ? 'Supported' : 'Not detected'}
                  </span>
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
              {health?.ffmpeg.available ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span className="text-emerald-400">Installed</span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-red-400" aria-hidden="true" />
                  <span className="text-red-400">Missing</span>
                </>
              )}
            </div>
          </div>

          <div className="p-4 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-100">YouTube Link Importer (yt-dlp)</p>
              <p className="text-xs text-slate-400">
                {health?.ytdlp.available
                  ? `yt-dlp ${health.ytdlp.version} ready for YouTube metadata extraction and MP4 ingestion.`
                  : health?.ytdlp.error || 'yt-dlp was not detected on PATH or standard Windows install locations.'}
              </p>
              {health?.ytdlp.available && health.ytdlp.binaryPath && (
                <p className="text-xs text-slate-500">
                  Executable: <span className="font-mono text-slate-400">{health.ytdlp.binaryPath}</span>
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
              {health?.ytdlp.available ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span className="text-emerald-400">yt-dlp Ready</span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-red-400" aria-hidden="true" />
                  <span className="text-red-400">Missing</span>
                </>
              )}
            </div>
          </div>

          <div className="p-4 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-100">Gemini AI Server Connection</p>
              <p className="text-xs text-slate-400">
                Model: <span className="font-mono text-slate-300">{health?.geminiModel || 'gemini-4-hydrogen'}</span> · Configured via server environment variables only.
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
              {health?.geminiConfigured ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span className="text-emerald-400">Configured</span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  <span className="text-amber-400">Not Configured</span>
                </>
              )}
            </div>
          </div>

          {health?.runtime && (
            <div className="p-4 flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-sm font-medium text-slate-100">Backend Runtime & Local Storage</p>
                <p className="text-xs text-slate-400">
                  OS: <span className="font-mono text-slate-300">{health.runtime.platform} ({health.runtime.arch})</span> · Node{' '}
                  <span className="font-mono text-slate-300">{health.runtime.nodeVersion}</span>
                </p>
                <p className="text-xs text-slate-500 break-all">
                  Storage folder: <span className="font-mono text-slate-400">{health.runtime.storageDir}</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-400">
                  {health.runtime.platform === 'win32' ? 'Windows Local' : 'Active'}
                </span>
              </div>
            </div>
          )}
        </div>

        {health && !health.ffmpeg.available && (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4 space-y-2">
            <p className="text-xs font-semibold text-amber-300">Windows FFmpeg Installation Steps</p>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300">
              {health.ffmpeg.windowsInstallGuide.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          </div>
        )}

        {health && !health.ytdlp.available && (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4 space-y-2">
            <p className="text-xs font-semibold text-amber-300">Windows yt-dlp Installation Steps</p>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300">
              {health.ytdlp.windowsInstallGuide.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          </div>
        )}
      </section>

      {/* Default Export Preferences */}
      {settings && (
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-slate-100">Default Clip Preferences</h2>

          <form
            onSubmit={handleSave}
            className="rounded-xl border border-white/[0.07] bg-[#12161F] p-5 space-y-5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="pref-aspect" className="block text-xs text-slate-400">
                  Default Aspect Ratio
                </label>
                <select
                  id="pref-aspect"
                  value={settings.defaultAspectRatio}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultAspectRatio: e.target.value as AspectRatio,
                    })
                  }
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100"
                >
                  <option value="9:16">9:16 Vertical (1080×1920)</option>
                  <option value="1:1">1:1 Square (1080×1080)</option>
                  <option value="16:9">16:9 Landscape (1920×1080)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pref-reframe" className="block text-xs text-slate-400">
                  Default Reframing Mode
                </label>
                <select
                  id="pref-reframe"
                  value={settings.defaultReframeMode}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultReframeMode: e.target.value as ReframeMode,
                    })
                  }
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100"
                >
                  <option value="smart_crop">Smart Speaker Crop</option>
                  <option value="split_screen">Two-Speaker Split Screen</option>
                  <option value="center_crop">Center Crop</option>
                  <option value="fit_blur">Fit + Blur Background</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pref-quality" className="block text-xs text-slate-400">
                  Default Export Quality
                </label>
                <select
                  id="pref-quality"
                  value={settings.defaultQuality}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultQuality: e.target.value as OutputQuality,
                    })
                  }
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100"
                >
                  <option value="high">High (CRF 18)</option>
                  <option value="balanced">Balanced (CRF 22)</option>
                  <option value="fast">Fast (CRF 26)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pref-caption-preset" className="block text-xs text-slate-400">
                  Default Caption Preset
                </label>
                <select
                  id="pref-caption-preset"
                  value={settings.defaultCaptionPreset}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultCaptionPreset: e.target.value as CaptionPresetId,
                    })
                  }
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-sm text-slate-100"
                >
                  <option value="clean">Clean Subtitles</option>
                  <option value="bold_highlight">Bold Highlighted Keywords</option>
                  <option value="viral_large">Large Viral Captions</option>
                  <option value="minimal_pro">Minimal Professional</option>
                  <option value="custom">Custom Style</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pref-duration" className="block text-xs text-slate-400">
                  Preferred AI Clip Target Duration (seconds)
                </label>
                <input
                  id="pref-duration"
                  type="number"
                  min={10}
                  max={180}
                  value={settings.preferredClipDurationSec}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      preferredClipDurationSec: Number(e.target.value) || 45,
                    })
                  }
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-sm tabular-nums text-slate-100"
                />
              </div>

              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.defaultCaptionEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        defaultCaptionEnabled: e.target.checked,
                      })
                    }
                    className="accent-amber-500"
                  />
                  <span>Enable captions on new clips by default</span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
              <span className="text-xs text-emerald-400">{savedNotice || ''}</span>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-amber-400 transition-colors disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{saving ? 'Saving...' : 'Save Defaults'}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Storage Breakdown & Cleanup */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-100">Local Storage Usage</h2>

        <div className="rounded-xl border border-white/[0.07] bg-[#12161F] p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums">
            <div className="space-y-0.5">
              <p className="font-sans text-xs text-slate-400">Original Videos</p>
              <p className="text-base font-semibold text-slate-100">
                {health ? formatBytes(health.storage.uploadsBytes) : '0 B'}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="font-sans text-xs text-slate-400">Rendered Clips</p>
              <p className="text-base font-semibold text-slate-100">
                {health ? formatBytes(health.storage.clipsBytes) : '0 B'}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="font-sans text-xs text-slate-400">Thumbnails</p>
              <p className="text-base font-semibold text-slate-100">
                {health ? formatBytes(health.storage.thumbnailsBytes) : '0 B'}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="font-sans text-xs text-slate-400">Subtitle / Temp Cache</p>
              <p className="text-base font-semibold text-slate-100">
                {health
                  ? formatBytes(health.storage.subtitlesBytes + health.storage.exportsBytes)
                  : '0 B'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <HardDrive className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
              <span>
                {cleanupNotice ||
                  'Cleaning temporary cache removes generated ASS subtitle files without affecting your original videos or MP4 clips.'}
              </span>
            </div>
            <button
              type="button"
              disabled={cleaning}
              onClick={handleCleanup}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{cleaning ? 'Cleaning...' : 'Clean Temp Cache'}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
