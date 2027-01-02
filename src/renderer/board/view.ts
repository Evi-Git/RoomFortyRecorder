// [RoomFortyRecorder] The strategy board: what part of the map is on screen.
import { MAP_H, MAP_W } from './model';

/** The shown part in map units: its left, top and width (height is 16:9). */
export type View = { x: number; y: number; w: number };

export const FULL_VIEW: View = { x: 0, y: 0, w: MAP_W };
const MIN_W = MAP_W / 8;

export const heightOf = (w: number) => (w * MAP_H) / MAP_W;

const within = (v: number, low: number, high: number) =>
  Math.min(high, Math.max(low, v));

const clamp = ({ x, y, w }: View): View => {
  const width = within(w, MIN_W, MAP_W);
  return {
    x: within(x, 0, MAP_W - width),
    y: within(y, 0, MAP_H - heightOf(width)),
    w: width,
  };
};

/** A factor above 1 zooms in. The map point (px, py) stays where it is. */
export const zoomAt = (
  view: View,
  factor: number,
  px: number,
  py: number,
): View => {
  const w = within(view.w / factor, MIN_W, MAP_W);
  const k = w / view.w;
  return clamp({ x: px - (px - view.x) * k, y: py - (py - view.y) * k, w });
};

/** Move the view by map units. */
export const panBy = (view: View, dx: number, dy: number): View =>
  clamp({ x: view.x + dx, y: view.y + dy, w: view.w });

export const viewBoxOf = ({ x, y, w }: View) => `${x} ${y} ${w} ${heightOf(w)}`;
