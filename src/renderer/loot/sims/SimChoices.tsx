// [RoomFortyRecorder] What to sim: the difficulty and how many targets.
import React from 'react';
import { Segmented } from '../../components/Segmented/Segmented';
import type { SimContent } from '../model';
import { SIM_TARGET_CHOICES, SimPick } from './derive';

export type ContentChoice = { key: SimContent; label: string };

type Props = {
  /** The tracked raid difficulties; none: only targets are chosen. */
  contents: ContentChoice[];
  what: SimPick;
  onChange: (what: SimPick) => void;
};

const SimChoices = ({ contents, what, onChange }: Props) => (
  <>
    {contents.length > 0 && (
      <Segmented
        size="xs"
        label="Difficulty to sim"
        value={what.content}
        onChange={(content) => onChange({ ...what, content })}
        items={contents}
      />
    )}
    <Segmented
      size="xs"
      label="Targets to sim"
      value={what.targets}
      onChange={(targets) => onChange({ ...what, targets })}
      items={SIM_TARGET_CHOICES}
    />
  </>
);

export default SimChoices;
