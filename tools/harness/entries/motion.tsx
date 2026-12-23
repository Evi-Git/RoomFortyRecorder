import '../mock';
import { createRoot } from 'react-dom/client';
import React from 'react';
import { ArrowBigUpDash } from 'lucide-react';
import Spinner from 'renderer/components/Spinner/Spinner';
import Progress, {
  GlideBar,
  ProgressRing,
} from 'renderer/components/Progress/Progress';
import {
  CardGridSkeleton,
  LoadingState,
  TableSkeleton,
  TimelineSkeleton,
} from 'renderer/components/States/States';
import Dot from 'renderer/containers/ApplicationStatusCard/Dot';
import AmbientLayer from 'renderer/components/Glass/AmbientLayer';

// Every Atmospheric Glass §6 motion/loading primitive on one page, to check a
// colorway or reduced motion at a glance:
//   ?entry=motion&theme=warm-linen&motion=reduced
// Arbitrary Tailwind values here aren't in the app's CSS build (tools/ isn't scanned).
const ROW = { gridTemplateColumns: '110px minmax(0, 1fr) 96px' };

const Card = ({
  title,
  children,
}: React.PropsWithChildren<{ title: string }>) => (
  <section className="flex flex-col gap-y-3 rounded-lg border border-panel-line bg-panel p-4">
    <h2 className="m-0 text-sm font-semibold text-foreground-lighter">
      {title}
    </h2>
    {children}
  </section>
);

const Gallery = () => (
  <div className="min-h-screen p-6 font-sans text-foreground-lighter">
    <AmbientLayer />
    <h1 className="m-0 mb-4 font-display text-lg">
      Motion &amp; loading primitives ·{' '}
      <span className="text-foreground">
        {document.documentElement.dataset.theme} ·{' '}
        {document.documentElement.dataset.motion}
      </span>
    </h1>
    <div className="grid grid-cols-2 gap-4">
      <Card title="Spinner (14 inline / 20 standalone)">
        <div className="flex items-center gap-x-6">
          <Spinner size={14} label="Loading pulls…" />
          <Spinner size={20} />
        </div>
      </Card>
      <Card title="Status dots">
        <div className="flex items-center gap-x-6 text-[13px]">
          <span className="flex items-center gap-x-2">
            <Dot tone="rec" pulse /> Recording
          </span>
          <span className="flex items-center gap-x-2">
            <Dot tone="good" /> Ready
          </span>
          <span className="flex items-center gap-x-2">
            <Dot tone="warn" pulse /> Finishing
          </span>
        </div>
      </Card>
      <Card title="Update arrow glow">
        <div className="flex items-center gap-x-4 text-[13px]">
          <span className="ag-update-glow inline-flex h-7 w-7 items-center justify-center rounded-lg text-brand">
            <ArrowBigUpDash size={16} aria-hidden="true" />
          </span>
          Something to update
        </div>
      </Card>
      <Card title="Parser queue: active · queued · unavailable">
        <div className="flex flex-col gap-y-2">
          <div
            style={ROW}
            className="grid items-center gap-x-3 rounded-md border border-panel-line bg-panel-raised px-3 py-2.5 text-[13px]"
          >
            <span>Pull #142</span>
            <Progress value={62} sheen />
            <span className="num text-right text-foreground">62%</span>
          </div>
          <div
            style={ROW}
            className="grid items-center gap-x-3 rounded-md border border-panel-line bg-panel-raised px-3 py-2.5 text-[13px]"
          >
            <span>Pull #141</span>
            <GlideBar />
            <span className="text-right text-foreground">Waiting</span>
          </div>
          <div
            style={ROW}
            className="grid items-center gap-x-3 rounded-md border border-panel-line bg-panel-raised px-3 py-2.5 text-[13px]"
          >
            <span>Pull #140</span>
            <span />
            <span className="ml-auto whitespace-nowrap rounded-full border border-error-border bg-error/15 px-2 py-0.5 text-[11px] font-semibold text-error-text">
              Unavailable
            </span>
          </div>
        </div>
      </Card>
      <Card title="Upload ring · kill video pill">
        <div className="flex items-center gap-x-6">
          <ProgressRing value={68}>
            <span className="num text-[10px]">68</span>
          </ProgressRing>
          <div
            style={{ width: 340 }}
            className="glass-hud flex items-center gap-3 rounded-[14px] border border-panel-line px-4 py-2.5 text-sm"
          >
            <span className="whitespace-nowrap font-semibold">Kill video</span>
            <Progress value={41} sheen />
            <span className="num text-foreground">41%</span>
          </div>
        </div>
      </Card>
      <Card title="TableSkeleton">
        <TableSkeleton rows={4} />
      </Card>
      <Card title="TimelineSkeleton">
        <TimelineSkeleton />
      </Card>
      <Card title="CardGridSkeleton">
        <CardGridSkeleton />
      </Card>
      <Card title="LoadingState">
        <LoadingState label="Loading the team report…" />
      </Card>
    </div>
  </div>
);

createRoot(document.getElementById('root')!).render(<Gallery />);
