// [RoomFortyRecorder] A guide's pages, in order, under their phases.
import React from 'react';
import { cn } from '../components/utils';
import { BoardData, pagesByPhase } from './model';

const PageList = ({
  data,
  current,
  onPick,
  marked,
  only,
  actions,
}: {
  data: BoardData;
  current: string | null;
  onPick: (id: string) => void;
  /** Pages with a job for me. */
  marked: ReadonlySet<string>;
  /** Show only those. */
  only: boolean;
  /** Buttons at a row's right end. */
  actions?: (id: string) => React.ReactNode;
}) => {
  const phases = pagesByPhase(data);
  // Numbered over all pages, whatever is shown.
  const numbers = new Map(
    phases.flatMap((p) => p.pages).map(([id], i) => [id, i + 1]),
  );
  return (
    <nav aria-label="Pages" className="flex flex-col gap-2">
      {phases.map(({ phase, pages }) => {
        const shown = only ? pages.filter(([id]) => marked.has(id)) : pages;
        if (!shown.length) return null;
        return (
          <div key={pages[0][0]}>
            {phase && (
              <h3 className="px-2 pb-1 text-xs font-semibold text-foreground">
                {phase}
              </h3>
            )}
            <ul className="flex flex-col gap-0.5">
              {shown.map(([id, page]) => {
                const title = page.title || `Page ${numbers.get(id)}`;
                return (
                  <li
                    key={id}
                    className={cn(
                      'flex items-center gap-1 rounded-md',
                      id === current &&
                        'bg-row-selected shadow-[inset_3px_0_0_0_hsl(var(--brand))]',
                    )}
                  >
                    <button
                      type="button"
                      aria-current={id === current ? 'page' : undefined}
                      title={title}
                      onClick={() => onPick(id)}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground-lighter focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
                    >
                      <span className="num w-5 shrink-0 text-right text-foreground">
                        {numbers.get(id)}
                      </span>
                      <span className="line-clamp-2 min-w-0 flex-1 break-words">
                        {title}
                      </span>
                      {marked.has(id) && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-brand">
                          <span className="sr-only">has a job for you</span>
                        </span>
                      )}
                    </button>
                    {actions?.(id)}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
};

export default PageList;
