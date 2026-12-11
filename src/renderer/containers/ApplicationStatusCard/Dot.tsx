import { cn } from 'renderer/components/utils';
import Spinner from 'renderer/components/Spinner/Spinner';
import type { Tone } from 'renderer/sidebarStatus';

/**
 * [RoomFortyRecorder] The 8 px dot on the sidebar's status card: crimson
 * recording (breathing halo, motion.css), green ready, brass busy, red
 * broken, yellow needs a look, grey nothing to say. A busy state (`pulse`)
 * other than recording shows the 14px spinner instead: nothing blinks.
 */
const TONES: Record<Tone, string> = {
  rec: 'ag-dot-rec',
  good: 'ag-dot-ready shadow-[0_0_0_3px_rgba(45,216,127,0.18)]',
  brass: 'bg-brand shadow-[0_0_0_3px_rgba(204,168,92,0.2)]',
  bad: 'bg-error-text shadow-[0_0_0_3px_rgba(240,98,98,0.2)]',
  warn: 'bg-yellow-400 shadow-[0_0_0_3px_rgba(250,204,21,0.18)]',
  quiet: 'bg-foreground',
};

export const TONE_TEXT: Record<Tone, string> = {
  rec: 'text-foreground-lighter',
  good: 'text-foreground-lighter',
  brass: 'text-foreground-lighter',
  bad: 'text-error-text',
  warn: 'text-yellow-400',
  quiet: 'text-foreground',
};

const SPINNER_TONES: Record<Tone, string> = {
  rec: 'text-brand',
  good: 'text-success',
  brass: 'text-brand',
  bad: 'text-error-text',
  warn: 'text-warning',
  quiet: 'text-foreground',
};

const Dot = ({
  tone,
  pulse = false,
  className,
}: {
  tone: Tone;
  pulse?: boolean;
  className?: string;
}) => {
  if (pulse && tone !== 'rec') {
    return (
      <span data-tone={tone} className={cn('inline-flex', className)}>
        <Spinner size={14} decorative className={SPINNER_TONES[tone]} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      data-tone={tone}
      className={cn(
        'inline-block h-2 w-2 shrink-0 rounded-full',
        TONES[tone],
        className,
      )}
    />
  );
};

export default Dot;
