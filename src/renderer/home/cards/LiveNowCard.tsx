import { Pages } from 'main/types';
import { allows } from '../../usePermissions';
import { useCardData } from '../useCardData';
import { Card, GoLink } from './Card';
import type { CardProps } from './types';

type Streams = { allowed: boolean; streams: { name: string }[] };

const ipc = window.electron.ipcRenderer;

const loadStreams = async () => {
  const list = (await ipc.invoke('liveListStreams', [])) as Streams;
  return { ok: true as const, data: list };
};

/** Who is streaming right now; not shown when nobody is. */
const LiveNowCard = ({ active, goTo, permissions }: CardProps) => {
  const live = useCardData<Streams>({
    active,
    enabled: allows(permissions, 'liveWatch'),
    load: loadStreams,
    everyMs: 15000,
  });
  const streams = live.data?.allowed ? live.data.streams : [];
  if (!allows(permissions, 'liveWatch') || streams.length === 0) return null;
  return (
    <Card
      id="live"
      title="Live now"
      link={
        <GoLink goTo={goTo} to={{ page: Pages.Live }}>
          Watch
        </GoLink>
      }
    >
      <ul className="m-0 flex list-none flex-col gap-y-1.5 p-0">
        {streams.map((s) => (
          <li
            key={s.name}
            className="flex items-center gap-x-2 text-sm text-foreground-lighter"
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-green-400"
            />
            {s.name}
          </li>
        ))}
      </ul>
    </Card>
  );
};

export default LiveNowCard;
