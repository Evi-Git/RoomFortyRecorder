// [RoomFortyRecorder] Strategy board: a page's name and phase.
import React from 'react';
import { Button } from '../components/Button/Button';
import { Input } from '../components/Input/Input';
import type { Editing } from './editing';
import { BOARD_LIMITS } from './model';
import { renamePhase, setPage, setPhase } from './ops';

type Props = Pick<Editing, 'data' | 'pageId' | 'send'>;

/** A typed value that is saved when the field is left. */
const useDraft = (stored: string, save: (value: string) => void) => {
  const [draft, setDraft] = React.useState<string | null>(null);
  const ref = React.useRef<string | null>(null);
  const set = (value: string | null) => {
    ref.current = value;
    setDraft(value);
  };
  const commit = () => {
    const typed = ref.current?.trim();
    set(null);
    if (typed !== undefined && typed !== stored) save(typed);
  };
  // The field can go away without losing the focus first.
  const last = React.useRef(commit);
  React.useEffect(() => {
    last.current = commit;
  });
  React.useLayoutEffect(() => () => last.current(), []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') commit();
    else if (e.key === 'Escape') set(null);
    else return;
    e.preventDefault();
  };
  return { value: draft ?? stored, set, commit, onKeyDown };
};

const INPUT = 'h-8 border-panel-line bg-panel px-2 py-1';

const Fields = ({ data, pageId, send }: Props) => {
  const id = React.useId();
  const page = data.pages[pageId];
  const title = useDraft(page.title, (value) =>
    send(setPage(pageId, 'title', value)),
  );
  const [full, setFull] = React.useState(false);
  const phase = useDraft(page.phase, (value) => {
    const ops = setPhase(data, pageId, value);
    setFull(!ops.length);
    send(ops);
  });
  const pages = Object.values(data.pages);
  const phases = [...new Set(pages.map((p) => p.phase).filter(Boolean))];
  const inPhase = pages.filter((p) => p.phase === page.phase).length;
  const to = phase.value.trim();

  return (
    <div className="flex flex-wrap items-end gap-2">
      <label
        htmlFor={`${id}-title`}
        className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-foreground"
      >
        Page name
        <Input
          id={`${id}-title`}
          className={INPUT}
          maxLength={BOARD_LIMITS.title}
          value={title.value}
          onChange={(e) => title.set(e.target.value)}
          onBlur={title.commit}
          onKeyDown={title.onKeyDown}
        />
      </label>
      {/* Left as a whole: going on to the rename button saves nothing yet. */}
      <div
        className="flex items-end gap-2"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) phase.commit();
        }}
      >
        <label
          htmlFor={`${id}-phase`}
          className="flex w-36 flex-col gap-1 text-xs text-foreground"
        >
          Phase
          <Input
            id={`${id}-phase`}
            className={INPUT}
            list={`${id}-phases`}
            maxLength={BOARD_LIMITS.phase}
            value={phase.value}
            onChange={(e) => phase.set(e.target.value)}
            onKeyDown={phase.onKeyDown}
          />
        </label>
        <datalist id={`${id}-phases`}>
          {phases.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {page.phase && to !== page.phase && inPhase > 1 && (
          <Button
            variant="outline"
            size="xs"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              phase.set(null);
              const ops = renamePhase(data, page.phase, to);
              setFull(!ops.length);
              send(ops);
            }}
          >
            Rename {page.phase} on all {inPhase} pages
          </Button>
        )}
      </div>
      {full && (
        <p role="alert" className="m-0 w-full text-[13px] text-warning">
          That phase has no room: the shared things would come along, and a page
          holds at most {BOARD_LIMITS.perPage}.
        </p>
      )}
    </div>
  );
};

const PageFields = (props: Props) => {
  const { data, pageId } = props;
  return data.pages[pageId] ? <Fields key={pageId} {...props} /> : null;
};

export default PageFields;
