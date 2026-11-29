import React from 'react';
import { RefreshCw } from 'lucide-react';
import { PersonalChannelsDialog } from '../Coaching';
import {
  BossPercentHint,
  ImportFromLogs,
  UploadFromLog,
} from './summary/ImportTools';
import NightPicker from '../logs/NightPicker';
import type { CalendarNight } from '../logs/nightCalendar';
import { SECONDARY_BUTTON } from './constants';
import type { View } from './types';

interface ActionsBarProps {
  view: View;
  nightList: CalendarNight[];
  shownNights: string[];
  setPicked: (nights: string[]) => void;
  loadPulls: () => void;
  bossPercentHints: BossPercentHint[];
  tracked: string[];
  canEdit: boolean;
  officer: boolean;
  reloadSummaries: () => void;
}

/** The Dashboard header's buttons: night picker, refresh, upload, channels. */
const ActionsBar = (props: ActionsBarProps) => {
  const {
    view,
    nightList,
    shownNights,
    setPicked,
    loadPulls,
    bossPercentHints,
    tracked,
    canEdit,
    officer,
    reloadSummaries,
  } = props;
  const [channelsOpen, setChannelsOpen] = React.useState(false);

  return (
    <>
      {view === 'pulls' && (
        <>
          <NightPicker
            showLabel={false}
            nights={nightList}
            night={shownNights[0] ?? ''}
            picked={shownNights}
            onPick={(n) => setPicked([n])}
            onPickMany={setPicked}
          />
          <button
            type="button"
            className={`${SECONDARY_BUTTON} w-9 justify-center px-0`}
            aria-label="Refresh"
            title="Refresh"
            onClick={() => loadPulls()}
          >
            <RefreshCw size={14} />
          </button>
        </>
      )}
      {view !== 'pulls' && view !== 'journal' && (
        <>
          <UploadFromLog
            hints={bossPercentHints}
            tracked={tracked}
            onUploaded={reloadSummaries}
          />
          {canEdit && <ImportFromLogs onImported={reloadSummaries} />}
        </>
      )}
      {officer && (
        <button
          type="button"
          className={SECONDARY_BUTTON}
          onClick={() => setChannelsOpen(true)}
          aria-label="Personal channels"
          title="Personal channels: which raider owns which Discord channel, for sending clips"
        >
          Channels
        </button>
      )}
      <PersonalChannelsDialog
        open={channelsOpen}
        onOpenChange={setChannelsOpen}
      />
    </>
  );
};

export default ActionsBar;
