/**
 * [RoomFortyRecorder] Home ("Your week"): the page the app opens on.
 * Placeholder from the wave 1b foundation; the Home worker fills it in.
 */
import { PageHeader } from '../components/PageHeader/PageHeader';

const HomePage = () => (
  <div className="flex flex-col w-full h-full bg-walnut text-foreground-lighter pt-[32px]">
    <PageHeader className="px-7 pt-5" title="Your week" />
  </div>
);

export default HomePage;
