import { Clapperboard, Download, Play, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AspectRatio, Clip } from '../../shared/types';
import { formatBytes, formatTimecode } from '../../shared/clipValidation';

interface GeneratedClipsViewProps {
  clips: Clip[];
  onEditClip: (clip: Clip) => void;
  onOpenProject: (projectId: string) => void;
  onDeleteClip: (clipId: string) => Promise<void>;
}

export function GeneratedClipsView({
  clips,
  onEditClip,
  onOpenProject,
  onDeleteClip,
}: GeneratedClipsViewProps) {
  const [search, setSearch] = useState('');
  const [aspectFilter, setAspectFilter] = useState<'all' | AspectRatio>('all');
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);

  const renderedClips = useMemo(
    () => clips.filter((c) => c.status === 'completed' && c.outputUrl),
    [clips]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return renderedClips.filter((c) => {
      if (aspectFilter !== 'all' && c.aspectRatio !== aspectFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.projectTitle ?? '').toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    });
  }, [renderedClips, search, aspectFilter]);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 lg:px-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-50">Generated Clips</h1>
          <p className="text-sm text-slate-400">
            All FFmpeg-rendered MP4 clips ready for preview and local download.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search clips..."
              aria-label="Search generated clips"
              className="w-52 rounded-lg border border-white/[0.1] bg-[#12161F] pl-9 pr-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div
            role="group"
            aria-label="Filter clips by aspect ratio"
            className="flex items-center gap-1 rounded-lg bg-[#12161F] p-1 border border-white/[0.07]"
          >
            {(['all', '9:16', '1:1', '16:9'] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => setAspectFilter(ratio)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  aspectFilter === ratio
                    ? 'bg-white/[0.1] text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {ratio === 'all' ? 'All Ratios' : ratio}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#12161F]/50 px-6 py-14 text-center space-y-3">
          <Clapperboard className="mx-auto h-7 w-7 text-slate-500" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-200">
            {renderedClips.length === 0 ? 'No rendered clips yet' : 'No clips match your filter'}
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {renderedClips.length === 0
              ? 'Open any project, select a suggested or manual clip, and click Render Clip to generate a downloadable MP4.'
              : 'Try switching aspect ratio or clearing your search query.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((clip) => (
            <div
              key={clip.id}
              className="flex flex-col rounded-xl border border-white/[0.07] bg-[#12161F] overflow-hidden"
            >
              <div className="relative bg-black aspect-[9/12] flex items-center justify-center overflow-hidden">
                {playingClipId === clip.id && clip.outputUrl ? (
                  <video
                    src={clip.outputUrl}
                    controls
                    autoPlay
                    playsInline
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setPlayingClipId(clip.id)}
                    aria-label={`Play clip ${clip.title}`}
                    className="group relative h-full w-full flex items-center justify-center"
                  >
                    {clip.thumbnailUrl ? (
                      <img
                        src={clip.thumbnailUrl}
                        alt={clip.title}
                        className="h-full w-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                      />
                    ) : (
                      <Clapperboard className="h-8 w-8 text-slate-600" aria-hidden="true" />
                    )}
                    <span className="absolute flex h-12 w-12 items-center justify-center rounded-full bg-black/70 text-amber-400 border border-white/15 group-hover:scale-105 transition-transform">
                      <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </button>
                )}
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-slate-100 truncate">{clip.title}</h2>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400 font-mono tabular-nums">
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
                        <button
                          type="button"
                          onClick={() => onOpenProject(clip.projectId)}
                          className="font-sans text-slate-400 hover:text-amber-400 truncate max-w-[140px]"
                        >
                          {clip.projectTitle}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => onEditClip(clip)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-amber-400 transition-colors"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>

                  <div className="flex items-center gap-2">
                    {clip.downloadUrl && (
                      <a
                        href={clip.downloadUrl}
                        download
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-amber-400 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteClip(clip.id)}
                      aria-label={`Delete clip ${clip.title}`}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/10 hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
