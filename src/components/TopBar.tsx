import { ChevronRight, Menu, Upload } from 'lucide-react';

interface TopBarProps {
  breadcrumbs: Array<{ label: string; onClick?: () => void }>;
  onOpenMobileNav: () => void;
  onUploadClick: () => void;
  hideUploadButton?: boolean;
  subtleUploadButton?: boolean;
}

export function TopBar({
  breadcrumbs,
  onOpenMobileNav,
  onUploadClick,
  hideUploadButton = false,
  subtleUploadButton = false,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-white/[0.07] bg-[#0B0D11]/90 px-5 lg:px-8 backdrop-blur-md">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="lg:hidden rounded-lg p-2 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
        >
          <Menu className="h-5 w-5" />
        </button>

        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <div key={`${crumb.label}-${idx}`} className="flex items-center gap-1.5 min-w-0">
                {idx > 0 && (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-600" aria-hidden="true" />
                )}
                {crumb.onClick && !isLast ? (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    className="text-slate-400 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:underline"
                  >
                    {crumb.label}
                  </button>
                ) : (
                  <span
                    className={`truncate ${isLast ? 'font-medium text-slate-100' : 'text-slate-400'}`}
                  >
                    {crumb.label}
                  </span>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {!hideUploadButton && (
        <div className="shrink-0">
          <button
            type="button"
            onClick={onUploadClick}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0D11] ${
              subtleUploadButton
                ? 'border border-white/[0.14] bg-white/[0.04] text-slate-100 hover:bg-white/[0.09]'
                : 'bg-amber-500 text-[#0B0D11] hover:bg-amber-400'
            }`}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Upload Video</span>
          </button>
        </div>
      )}
    </header>
  );
}
