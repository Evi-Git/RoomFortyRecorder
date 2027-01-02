// [RoomFortyRecorder] Strategy board: writing a guide. Pages and groups on the
// left, the map with the page's text in the middle, what to put down (or what
// is picked) on the right. Keys: see onKey.
import React from 'react';
import { Magnet, Redo2, Undo2 } from 'lucide-react';
import { Button } from '../components/Button/Button';
import type { CollabOp } from '../plans/model';
import { hasModalDialog, isTyping } from '../plans/editor';
import type { SharedDoc } from '../plans/usePlanDoc';
import { TabContext } from '../tabs/tabs';
import { BoardMap, BoardMapHandle, ZoomButtons } from './BoardMap';
import { Editing, isWriting, Tool } from './editing';
import Groups from './Groups';
import KeysHelp from './KeysHelp';
import { BOARD_LIMITS, BoardData, BoardPeople, itemsOn, Mine } from './model';
import {
  addItems,
  COPY_OFFSET,
  copiesOf,
  deleteItems,
  duplicateItems,
  roomOn,
} from './ops';
import Overlay from './Overlay';
import PageFields from './PageFields';
import PageList from './PageList';
import PageMenu, { AddPage } from './PageMenu';
import PageText from './PageText';
import Palette from './Palette';
import { pictureFrom } from './picture';
import PictureButtons, { usePictureUpload } from './PictureButtons';
import Properties from './Properties';
import { thingName } from './Things';
import { useCanvas } from './useCanvas';

/** Things copied with Ctrl+C, also for another page or guide. */
let copied: {
  page: string;
  data: BoardData;
  ids: readonly string[];
  /** How often it was put down on the page it came from. */
  times: number;
} | null = null;
const COPIED = 'application/x-room-forty-board';

const NONE: ReadonlySet<string> = new Set();
/** While writing nothing is marked as mine. */
const NOBODY: Mine = { cids: new Set(), gids: new Set() };
/** One press of an arrow key, in parts of the map; with Shift ten times. */
const NUDGE = 1 / 400;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const BoardEditor = ({
  guideId,
  doc,
  pageId,
  people,
  picture,
  onOpen,
}: {
  guideId: string;
  doc: SharedDoc<BoardData>;
  pageId: string;
  people: BoardPeople;
  picture: string | null;
  onOpen: (pageId: string | null) => void;
}) => {
  const { data } = doc;
  const { active } = React.useContext(TabContext);
  const map = React.useRef<BoardMapHandle>(null);
  const [tool, setTool] = React.useState<Tool | null>(null);
  const [snap, setSnap] = React.useState(true);
  const [picked, setPicked] = React.useState<{
    page: string;
    ids: readonly string[];
  }>({ page: pageId, ids: [] });
  const here = new Set(itemsOn(data, pageId).map(([id]) => id));
  const selected =
    picked.page === pageId ? picked.ids.filter((id) => here.has(id)) : [];
  const send = (ops: CollabOp[]) => {
    if (ops.length) doc.send(ops, { docId: guideId, skipGone: true });
  };
  // The page the last copy or paste didn't fit on whole.
  const [short, setShort] = React.useState('');
  const select = (ids: readonly string[]) => {
    setPicked({ page: pageId, ids });
    setShort('');
  };
  const editing: Editing = {
    data,
    pageId,
    people,
    send,
    tool,
    setTool,
    selected,
    select,
  };
  const canvas = useCanvas(editing, map, snap);
  const upload = usePictureUpload({ pageId, send, data });
  const page = data.pages[pageId];

  const remove = () => {
    send(deleteItems(selected));
    select([]);
  };
  const duplicate = () => {
    const copies = duplicateItems(data, selected);
    send(copies.ops);
    if (copies.ids.length) select(copies.ids);
    setShort(copies.ids.length < selected.length ? pageId : '');
  };

  /** Picked with a key: what was in hand is put away. */
  const pickByKey = (ids: string[]) => {
    setTool(null);
    select(ids);
  };
  /** The next thing on the map (or the one before), bottom to top. */
  const pickNext = (by: number) => {
    const ids = [...here];
    if (!ids.length) return;
    const at = selected.length ? ids.indexOf(selected[0]) : by > 0 ? -1 : 0;
    pickByKey([ids[(at + by + ids.length) % ids.length]]);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!active || isWriting(e.target) || hasModalDialog()) return;
    const arrow = ARROWS[e.key];
    if (!arrow) canvas.settle();
    const key = e.key.toLowerCase();
    const act = (work: () => void) => {
      e.preventDefault();
      work();
    };
    if (e.ctrlKey || e.metaKey) {
      if (e.altKey) return;
      if (key === 'z') act(e.shiftKey ? doc.redo : doc.undo);
      else if (key === 'y') act(doc.redo);
      else if (key === 'd') act(duplicate);
      else if (key === 'a') act(() => pickByKey([...here]));
      return;
    }
    if (e.key === 'Escape') {
      // An open menu closes first, and a drag is dropped on its own.
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      if (canvas.letGo()) e.preventDefault();
      else if (tool) act(() => setTool(null));
      else if (selected.length) act(() => select([]));
      return;
    }
    if (!e.altKey && key === 'n') {
      act(() => pickNext(e.shiftKey ? -1 : 1));
      return;
    }
    if (!e.altKey && key === 'p' && tool) {
      act(canvas.putInMiddle);
      return;
    }
    if (!selected.length) return;
    if (e.key === 'Delete' || e.key === 'Backspace') act(remove);
    // In the colors the arrow keys pick another one.
    else if (arrow && !e.altKey && !isTyping(e.target))
      act(() => {
        const by = e.shiftKey ? 10 * NUDGE : NUDGE;
        canvas.nudge(arrow[0] * by, arrow[1] * by);
      });
  };

  const onCopy = (e: ClipboardEvent) => {
    if (!active || isWriting(e.target) || !selected.length) return;
    if (window.getSelection()?.toString()) return;
    copied = { page: pageId, data, ids: selected, times: 0 };
    e.clipboardData?.setData(COPIED, '1');
    e.preventDefault();
  };
  const onPaste = (e: ClipboardEvent) => {
    if (!active || isWriting(e.target) || hasModalDialog()) return;
    const file = pictureFrom(e.clipboardData);
    if (file) {
      e.preventDefault();
      upload.upload(file);
    } else if (copied && e.clipboardData?.types.includes(COPIED)) {
      e.preventDefault();
      // On the page it came from each copy lies beside the last one.
      if (copied.page === pageId) copied.times += 1;
      const aside = copied.page === pageId ? copied.times * COPY_OFFSET : 0;
      // A group of another guide isn't here.
      const fits = copiesOf(copied.data, copied.ids, aside).filter(
        (item) => item.kind !== 'group' || data.groups[item.gid],
      );
      const { ids, ops } = addItems(data, { page: pageId }, fits);
      send(ops);
      if (ids.length) select(ids);
      setShort(ids.length < fits.length ? pageId : '');
    }
  };

  // On the way down: before the page's own arrow keys.
  React.useEffect(() => {
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', canvas.settle);
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', canvas.settle);
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  });

  if (!page) return null;
  const asks = selected.length > 0 && !tool;
  const column = 'flex min-h-0 shrink-0 flex-col gap-3 overflow-y-auto';
  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className={`${column} w-52`}>
        <PageList
          data={data}
          current={pageId}
          onPick={onOpen}
          marked={NONE}
          only={false}
          actions={(id) => (
            <PageMenu data={data} id={id} send={send} onOpen={onOpen} />
          )}
        />
        <AddPage data={data} after={pageId} send={send} onOpen={onOpen} />
        <Groups {...editing} />
      </div>
      <section
        aria-label={page.title || 'Page'}
        className="flex min-w-0 flex-1 flex-col gap-2"
      >
        <PageFields key={pageId} data={data} pageId={pageId} send={send} />
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            aria-label="Undo"
            title="Undo my last change (Ctrl+Z)"
            disabled={!doc.canUndo}
            onClick={doc.undo}
          >
            <Undo2 size={16} />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Redo"
            title="Redo (Ctrl+Y)"
            disabled={!doc.canRedo}
            onClick={doc.redo}
          >
            <Redo2 size={16} />
          </Button>
          <Button
            variant={snap ? 'secondary' : 'ghost'}
            size="xs"
            aria-label="Snap"
            aria-pressed={snap}
            title="Snap to the grid and to other things (Alt: not now)"
            onClick={() => setSnap(!snap)}
          >
            <Magnet size={16} />
          </Button>
          <ZoomButtons map={map} />
          <KeysHelp />
          <span role="status" className="sr-only">
            {selected.length === 1
              ? `Picked: ${thingName(data.items[selected[0]], people, data.groups)}`
              : selected.length > 1
                ? `${selected.length} things picked`
                : ''}
          </span>
          <span className="flex-1" />
          <PictureButtons
            data={data}
            pageId={pageId}
            send={send}
            upload={upload}
          />
        </div>
        {(short === pageId ||
          (tool && roomOn(data, { page: pageId }) <= 0)) && (
          <p role="alert" className="m-0 text-[13px] text-warning">
            This page is full: it holds at most {BOARD_LIMITS.perPage} things.
          </p>
        )}
        <div
          className={`min-h-0 flex-1 ${tool ? '[&_svg]:cursor-crosshair' : ''}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = pictureFrom(e.dataTransfer);
            if (file) upload.upload(file);
            else canvas.dropAt(e.clientX, e.clientY);
          }}
        >
          <BoardMap
            ref={map}
            data={canvas.data}
            pageId={pageId}
            people={people}
            mine={NOBODY}
            lit={false}
            picture={picture}
            label={`Map of ${page.title || 'this page'}`}
            overlay={
              <Overlay
                data={canvas.data}
                selected={selected}
                band={canvas.band}
                along={canvas.along}
                onHandleDown={canvas.onHandleDown}
              />
            }
            onThingDown={canvas.onThingDown}
            onMapDown={canvas.onMapDown}
          />
        </div>
        <PageText data={data} pageId={pageId} people={people} send={send} />
      </section>
      <div className={`${column} w-60`}>
        {asks && <Properties {...editing} phase={page.phase} />}
        {/* Kept, with its tab and search, while something is picked. */}
        <div hidden={asks}>
          <Palette {...editing} />
        </div>
      </div>
    </div>
  );
};

export default BoardEditor;
