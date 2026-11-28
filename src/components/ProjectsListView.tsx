import { Film, Search, Trash2, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Project } from '../../shared/types';
import { formatBytes, formatTimecode } from '../../shared/clipValidation';

interface ProjectsListViewProps {
  projects: Project[];
  onOpenProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => Promise<void>;
  onUploadClick: () => void;
}

export function ProjectsListView({
  projects,
  onOpenProject,
  onDeleteProject,
  onUploadClick,
}: ProjectsListViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'uploaded' | 'failed'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.originalFilename.toLowerCase().includes(q)
      );
    });
  }, [projects, search, statusFilter]);

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteProject(id);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 lg:px-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-50">My Projects</h1>
          <p className="text-sm text-slate-400">
            All uploaded source videos and their clipping sessions stored locally in SQLite.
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
              placeholder="Search projects..."
              aria-label="Search projects"
              className="w-56 rounded-lg border border-white/[0.1] bg-[#12161F] pl-9 pr-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div
            role="group"
            aria-label="Filter projects by status"
            className="flex items-center gap-1 rounded-lg bg-[#12161F] p-1 border border-white/[0.07]"
          >
            {(
              [
                ['all', 'All'],
                ['uploaded', 'Ready'],
                ['completed', 'Analyzed'],
                ['failed', 'Failed'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-white/[0.1] text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.12] bg-[#12161F]/50 px-6 py-14 text-center space-y-4">
          <Film className="mx-auto h-7 w-7 text-slate-500" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-slate-200">
              {projects.length === 0 ? 'No projects created yet' : 'No projects match your filter'}
            </p>
            <p className="text-xs text-slate-400">
              {projects.length === 0
                ? 'Upload a video to start creating short clips.'
                : 'Try clearing your search or status filter.'}
            </p>
          </div>
          {projects.length === 0 && (
            <button
              type="button"
              onClick={onUploadClick}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-amber-400 transition-colors"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Upload Video</span>
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/[0.07] bg-[#12161F]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.07] text-xs font-medium text-slate-400">
                <th className="py-3 pl-4 pr-3">Video Project</th>
                <th className="py-3 px-3">Specs</th>
                <th className="py-3 px-3 text-right">Duration</th>
                <th className="py-3 px-3 text-right">Clips</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-sm">
              {filtered.map((project) => (
                <tr key={project.id} className="hover:bg-white/[0.02] transition-colors">
                  <td className="py-3 pl-4 pr-3">
                    <div className="flex items-center gap-3 min-w-[220px]">
                      <div className="h-11 w-20 shrink-0 rounded-md bg-[#0B0D11] overflow-hidden border border-white/[0.07]">
                        {project.thumbnailUrl ? (
                          <img
                            src={project.thumbnailUrl}
                            alt={project.title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-600">
                            <Film className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id)}
                          className="font-medium text-slate-100 hover:text-amber-400 transition-colors text-left truncate block max-w-[260px]"
                        >
                          {project.title}
                        </button>
                        <p className="text-xs text-slate-500 truncate max-w-[260px]">
                          {project.originalFilename}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                    {project.width}×{project.height} · {project.fps}fps · {formatBytes(project.fileSize)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-200 whitespace-nowrap">
                    {formatTimecode(project.duration)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap">
                    {project.renderedClipCount}/{project.clipCount}
                  </td>
                  <td className="py-3 px-3 text-xs whitespace-nowrap">
                    <span
                      className={
                        project.status === 'completed'
                          ? 'text-emerald-400'
                          : project.status === 'failed'
                            ? 'text-red-400'
                            : 'text-slate-300'
                      }
                    >
                      {project.status === 'uploaded'
                        ? 'Ready'
                        : project.status === 'completed'
                          ? 'Analyzed'
                          : project.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition-colors"
                      >
                        Open Studio
                      </button>

                      {confirmDeleteId === project.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingId === project.id}
                            onClick={() => handleConfirmDelete(project.id)}
                            className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                          >
                            {deletingId === project.id ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-200"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(project.id)}
                          aria-label={`Delete project ${project.title}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/10 hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
