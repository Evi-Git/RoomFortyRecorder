import { KillVideoStatus } from 'main/types';
import Progress, { GlideBar } from './components/Progress/Progress';
import { cn } from './components/utils';
import { useEffect, useState } from 'react';
import { getLocalePhrase, Language } from 'localisation/translations';
import { Phrase } from 'localisation/phrases';

const ipc = window.electron.ipcRenderer;

interface IProps {
  language: Language;
}

const KillVideoProgress = (props: IProps) => {
  const { language } = props;
  const [killVideoStatus, setKillVideoStatus] = useState<KillVideoStatus>({
    perc: 0,
    queued: 0,
  });

  const updateKillVideoStatus = (status: unknown) => {
    setKillVideoStatus(status as KillVideoStatus);
  };

  useEffect(() => {
    const off = ipc.on('updateKillVideoStatus', updateKillVideoStatus);

    return () => {
      off?.();
    };
  }, []);

  if (killVideoStatus.queued < 1) {
    return <></>;
  }

  const descr =
    killVideoStatus.queued > 1
      ? `${getLocalePhrase(language, Phrase.KillVideoCreating)} (+${killVideoStatus.queued - 1})`
      : getLocalePhrase(language, Phrase.KillVideoCreating);

  const progress =
    killVideoStatus.perc < 1
      ? `${getLocalePhrase(language, Phrase.Preparing)}…`
      : `${killVideoStatus.perc}%`;

  // Floating glass pill (layer 4): "Preparing…" glides until the first
  // percent arrives, then a determinate bar with the travelling sheen.
  return (
    <div
      role="status"
      className={cn(
        'fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[30rem] max-w-[calc(100vw-2rem)]',
        'glass-hud rounded-[14px] border border-panel-line px-4 py-2.5',
        'shadow-[0_10px_28px_-8px_rgba(0,0,0,0.45)]',
        'animate-in slide-in-from-bottom-full fade-in duration-300',
      )}
    >
      <div className="flex items-center gap-3">
        <span className="text-foreground-lighter text-sm font-semibold whitespace-nowrap">
          {descr}
        </span>
        {killVideoStatus.perc < 1 ? (
          <GlideBar label={progress} />
        ) : (
          <Progress value={killVideoStatus.perc} sheen />
        )}
        <span className="num text-foreground text-sm font-semibold text-right whitespace-nowrap">
          {progress}
        </span>
      </div>
    </div>
  );
};

export default KillVideoProgress;
