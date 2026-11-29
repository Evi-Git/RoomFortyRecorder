import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

/**
 * The card's header row: the section's summary line ("3 on time · 1 late or
 * early · 2 missed", "5 hits on 2 raiders"), in the same place and style in
 * every report section.
 */
export const SummaryRow = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-9 flex-wrap items-center gap-x-1 border-b border-panel-line px-3 py-1.5 text-[13px] text-foreground">
    {children}
  </div>
);

/** The expand chevron of a section row (the Deaths list's size and colour). */
export const RowChevron = ({ open }: { open: boolean }) => (
  <ChevronRight
    size={14}
    className={`shrink-0 text-foreground transition-transform ${open ? 'rotate-90' : ''}`}
  />
);
