// [RoomFortyRecorder] Strategy board editor: the keys and mouse tricks, in one
// list. The keys are in BoardEditor's onKey, the mouse in useCanvas.
import React from 'react';
import { Keyboard } from 'lucide-react';
import { Button } from '../components/Button/Button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/Popover/Popover';

export const KEYS: [keys: string, does: string][] = [
  ['Ctrl+Z / Ctrl+Y', 'Undo or redo my own changes'],
  ['Arrows', 'Move what is picked (Shift: further)'],
  ['N / Shift+N', 'Pick the next or previous thing'],
  ['P', 'Put what I hold in the middle of the map'],
  ['Ctrl+A', 'Pick everything'],
  ['Ctrl+D', 'Duplicate'],
  ['Ctrl+C / Ctrl+V', 'Copy to another page; paste a map picture'],
  ['Delete', 'Delete what is picked'],
  ['Escape', 'Let go'],
  ['Shift+click', 'Pick one more, or keep holding'],
  ['Alt while dragging', "Don't snap"],
  ['Wheel', 'Zoom'],
  ['Middle button+drag', 'Move the map (or Space+drag after a click on it)'],
];

const KeysHelp = () => (
  <Popover>
    <PopoverTrigger asChild>
      <Button variant="ghost" size="xs" aria-label="Keys" title="Keys">
        <Keyboard size={16} />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" aria-label="Keys" className="w-96 p-3">
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
        {KEYS.map(([keys, does]) => (
          <React.Fragment key={keys}>
            <dt className="whitespace-nowrap font-semibold">{keys}</dt>
            <dd className="m-0 text-foreground">{does}</dd>
          </React.Fragment>
        ))}
      </dl>
    </PopoverContent>
  </Popover>
);

export default KeysHelp;
