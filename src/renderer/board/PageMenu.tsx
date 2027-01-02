// [RoomFortyRecorder] Strategy board: what can be done with a page, and
// adding one.
import React from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { Button } from '../components/Button/Button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/Popover/Popover';
import type { Editing } from './editing';
import { BOARD_LIMITS, BoardData, sortedPages } from './model';
import { addPage, deletePage, duplicatePage, movePage, newId } from './ops';

const FULL = `A guide holds at most ${BOARD_LIMITS.pages} pages.`;
const full = (data: BoardData) =>
  Object.keys(data.pages).length >= BOARD_LIMITS.pages;

const PageMenu = ({
  data,
  id,
  send,
  onOpen,
}: Pick<Editing, 'data' | 'send'> & {
  id: string;
  onOpen: (id: string | null) => void;
}) => {
  const [open, setOpenState] = React.useState(false);
  const [sure, setSure] = React.useState(false);
  const setOpen = (on: boolean) => {
    setOpenState(on);
    setSure(false);
  };
  const pages = sortedPages(data);
  const index = pages.findIndex(([pid]) => pid === id);
  if (index === -1) return null;
  const title = pages[index][1].title || `Page ${index + 1}`;

  const item = (label: string, run: () => void, disabled = false) => (
    <Button
      variant="ghost"
      size="xs"
      className="justify-start"
      disabled={disabled}
      onClick={run}
    >
      {label}
    </Button>
  );
  const move = (label: string, by: -1 | 1) => {
    const ops = movePage(data, id, by);
    return item(
      label,
      () => {
        setOpen(false);
        send(ops);
      },
      !ops.length,
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="xs" aria-label={`Page menu: ${title}`}>
          <MoreHorizontal size={14} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-52 flex-col p-1">
        {move('Move up', -1)}
        {move('Move down', 1)}
        {item(
          'Duplicate',
          () => {
            const copy = newId('p');
            setOpen(false);
            send(duplicatePage(data, id, copy));
            onOpen(copy);
          },
          full(data),
        )}
        {full(data) && (
          <p className="m-0 px-2.5 text-xs text-foreground">{FULL}</p>
        )}
        {item(sure ? 'Delete this page?' : 'Delete', () => {
          if (!sure) {
            setSure(true);
            return;
          }
          setOpen(false);
          send(deletePage(data, id));
          onOpen((pages[index + 1] ?? pages[index - 1])?.[0] ?? null);
        })}
      </PopoverContent>
    </Popover>
  );
};

export const AddPage = ({
  data,
  after,
  send,
  onOpen,
}: Pick<Editing, 'data' | 'send'> & {
  /** null: at the end. */
  after: string | null;
  onOpen: (id: string) => void;
}) => (
  <div className="flex flex-col gap-1">
    <Button
      variant="outline"
      size="xs"
      disabled={full(data)}
      onClick={() => {
        const id = newId('p');
        send(addPage(data, id, after));
        onOpen(id);
      }}
    >
      <Plus size={14} className="mr-1.5" />
      Add page
    </Button>
    {full(data) && <p className="m-0 text-xs text-foreground">{FULL}</p>}
  </div>
);

export default PageMenu;
