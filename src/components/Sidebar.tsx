import {
  Clapperboard,
  Film,
  FolderOpen,
  LayoutDashboard,
  PlusCircle,
  Settings,
  X,
} from 'lucide-react';
import type { StorageStats } from '../../shared/types';
import { formatBytes } from '../../shared/clipValidation';

export type NavSection = 'dashboard' | 'new-project' | 'projects' | 'clips' | 'settings';

interface SidebarProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  storage: StorageStats | null;
  activeJobsCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'new-project', label: 'New Project', icon: PlusCircle },
  { id: 'projects', label: 'My Projects', icon: FolderOpen },
  { id: 'clips', label: 'Generated Clips', icon: Clapperboard },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeSection,
  onNavigate,
  storage,
  activeJobsCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (id: NavSection) => {
    onNavigate(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#10131A] border-r border-white/[0.07]">
      <div>
        <div className="flex h-16 items-center justify-between px-6 border-b border-white/[0.07]">
          <button
            type="button"
            onClick={() => handleSelect('dashboard')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-500 text-[#0B0D11]">
              <Film className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-[family-name:var(--font-display)] text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap">
              Cutline
            </span>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden rounded-md p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Main navigation" className="px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                  isActive
                    ? 'bg-white/[0.08] text-slate-50'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
                {item.id === 'dashboard' && activeJobsCount > 0 && (
                  <span className="ml-auto font-mono text-xs tabular-nums text-amber-400">
                    {activeJobsCount} running
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/[0.07] px-5 py-4 space-y-2.5">
        <div className="flex items-baseline justify-between text-xs">
          <span className="text-slate-400">Local Storage</span>
          <span className="font-mono tabular-nums text-slate-200">
            {storage ? formatBytes(storage.totalBytes) : '0 B'}
          </span>
        </div>
        <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
          <span>
            {storage?.projectCount ?? 0} {(storage?.projectCount ?? 0) === 1 ? 'project' : 'projects'}
          </span>
          <span>
            {storage?.renderedClipCount ?? 0} {(storage?.renderedClipCount ?? 0) === 1 ? 'clip' : 'clips'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
