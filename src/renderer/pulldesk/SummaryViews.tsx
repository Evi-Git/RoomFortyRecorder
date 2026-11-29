import JournalView from '../PullDeskJournal';
import { NightSummaryView } from './summary/NightSummaryView';
import { ProgressionView } from './summary/ProgressionView';
import type { View } from './types';

interface SummaryViewsProps {
  view: View;
  importTick: number;
  canEdit: boolean;
  onOpenPull: (id: string) => void;
  changeView: (next: View) => void;
}

/** The Dashboard views other than Pulls (night summary, progression, ...). */
const SummaryViews = (props: SummaryViewsProps) => {
  const { view, importTick, canEdit, onOpenPull, changeView } = props;
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-7 py-4 flex flex-col gap-y-4">
      {view === 'night' && (
        <NightSummaryView
          key={importTick}
          onOpenPull={onOpenPull}
          canEdit={canEdit}
        />
      )}
      {view === 'progression' && (
        <ProgressionView
          key={`p${importTick}`}
          phase="progression"
          onOpenPull={onOpenPull}
          canEdit={canEdit}
          onShowReclears={() => changeView('reclears')}
        />
      )}
      {view === 'compare' && (
        <ProgressionView
          key={`c${importTick}`}
          phase="progression"
          compareMode
          onOpenPull={onOpenPull}
          canEdit={canEdit}
        />
      )}
      {view === 'reclears' && (
        <ProgressionView
          key={`r${importTick}`}
          phase="reclear"
          onOpenPull={onOpenPull}
          canEdit={canEdit}
          onShowReclears={() => changeView('progression')}
        />
      )}
      {view === 'journal' && <JournalView canEdit={canEdit} />}
    </div>
  );
};

export default SummaryViews;
