// [RoomFortyRecorder] Calendar, Attendance tab: what goes around the table
// (wave 4): the legend, the officers' check of who had no pulls, how the rate
// is worked out, nights with Warcraft Logs imports, and people in the logs no
// roster card matched.
import React from 'react';
import { Button } from '../../components/Button/Button';
import { dayLabel } from '../../clock';
import { AttendanceNight, RESULT_LABEL } from '../model';
import { ResultMark } from './AttendanceTable';
import { RESULT_ORDER, unmatchedNights, unseen, wclNights } from './logic';

export const Legend = () => (
  <ul
    aria-label="Legend"
    className="m-0 flex list-none flex-wrap items-center gap-x-4 gap-y-1.5 p-0 text-xs text-foreground"
  >
    {RESULT_ORDER.map((r) => (
      <li key={r} className="flex items-center gap-1.5">
        <ResultMark result={r} />
        <span>{RESULT_LABEL[r]}</span>
      </li>
    ))}
    <li className="flex items-center gap-1.5">
      <ResultMark result="attended" marked />
      <span>Marked by an officer</span>
    </li>
  </ul>
);

export const Unseen = ({
  list,
  onNoShow,
}: {
  list: ReturnType<typeof unseen>;
  onNoShow: (night: AttendanceNight, pid: string) => void;
}) => {
  if (!list) return null;
  const { night, players } = list;
  return (
    <section
      aria-label="No pulls and no post out"
      className="text-[13px] text-foreground"
    >
      <h3 className="m-0 mb-1 font-display text-sm font-bold text-foreground-lighter">
        No pulls and no post out
      </h3>
      <p className="m-0 mb-1.5">
        {dayLabel(night.startAt)}:{' '}
        {players.length === 1 ? 'this one' : `these ${players.length}`} had no
        pulls and didn&apos;t post out. On the bench is fine; mark anyone who
        wasn&apos;t there.
      </p>
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0">
        {players.map((p) => (
          <li key={p.pid} className="flex items-center gap-2">
            <span className="text-foreground-lighter">{p.name}</span>
            <Button
              variant="outline"
              size="xs"
              aria-label={`Mark ${p.name} as a no-show`}
              onClick={() => onNoShow(night, p.pid)}
            >
              No-show
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
};

const Notes = ({ nights }: { nights: AttendanceNight[] }) => {
  const wcl = wclNights(nights);
  const unmatched = unmatchedNights(nights);
  return (
    <div className="flex flex-col gap-y-4 text-[13px] text-foreground">
      <p className="m-0" data-testid="rate-note">
        <b className="font-semibold text-foreground-lighter">Attendance rate</b>{' '}
        = there ÷ (there + out + no-shows). Everyone counts as there, playing or
        on the bench, unless they posted out or an officer marked a no-show.
        Attendance starts at a player&apos;s first sign-in to the app.
        Cancelled, no logs, upcoming and unscheduled nights are left out.
        Columns show the date, difficulty and pulls; newest first.
      </p>

      {wcl.length > 0 && (
        <section aria-label="Warcraft Logs imports">
          <h3 className="m-0 mb-1 font-display text-sm font-bold text-foreground-lighter">
            Warcraft Logs imports
          </h3>
          <ul className="m-0 list-none p-0">
            {wcl.map((n) => (
              <li key={`${n.nightId ?? 'u'}-${n.startAt}`}>
                {dayLabel(n.startAt)}: {n.wclPulls} of {n.pulls} pulls came from
                Warcraft Logs, which has no character ids, so those players are
                matched by name.
              </li>
            ))}
          </ul>
        </section>
      )}

      {unmatched.length > 0 && (
        <section aria-label="Unmatched in logs">
          <h3 className="m-0 mb-1 font-display text-sm font-bold text-foreground-lighter">
            Unmatched in logs
          </h3>
          <p className="m-0 mb-1">
            In the logs, but not on a roster card. Add them to a card (or add
            the character) to count them.
          </p>
          <ul className="m-0 list-none p-0">
            {unmatched.map((n) => (
              <li key={`${n.nightId ?? 'u'}-${n.startAt}`}>
                <span className="text-foreground-lighter">
                  {dayLabel(n.startAt)}
                </span>
                :{' '}
                {n.unmatched.map((u, i) => (
                  <React.Fragment key={u.name}>
                    {i > 0 ? ', ' : ''}
                    {u.name} ({u.pulls} {u.pulls === 1 ? 'pull' : 'pulls'}
                    {u.ambiguous ? ', ambiguous: matches two cards' : ''})
                  </React.Fragment>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export default Notes;
