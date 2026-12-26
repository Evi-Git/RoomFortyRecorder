// [RoomFortyRecorder] Cooldown plans: pick an item (health potion, healthstone,
// on-use gear) from a short list or by its ID.
import React from 'react';

export type PickedItem = {
  itemId: number;
  /** Its use spell: a cooldown line needs one (`PlanCd.spellId`). */
  spellId: number;
  name: string;
};

export type ItemPickerProps = {
  /** The button that opens it. */
  children: React.ReactElement;
  onPick: (item: PickedItem) => void;
  disabled?: boolean;
};

/** Foundation stub: filled in by the items slice. */
const ItemPicker = ({ children }: ItemPickerProps) => children;

export default ItemPicker;
