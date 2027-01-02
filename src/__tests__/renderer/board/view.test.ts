import { MAP_H, MAP_W } from '../../../renderer/board/model';
import {
  FULL_VIEW,
  panBy,
  viewBoxOf,
  zoomAt,
} from '../../../renderer/board/view';

describe('the board view', () => {
  it('keeps the point under the pointer where it is', () => {
    const view = zoomAt(FULL_VIEW, 2, 400, 300);
    expect(view.w).toBe(MAP_W / 2);
    expect((400 - view.x) / view.w).toBeCloseTo(400 / MAP_W);
    const h = (view.w * MAP_H) / MAP_W;
    expect((300 - view.y) / h).toBeCloseTo(300 / MAP_H);
  });

  it('clamps the zoom and stays inside the map', () => {
    expect(zoomAt(FULL_VIEW, 100, 800, 450).w).toBe(MAP_W / 8);
    expect(zoomAt(FULL_VIEW, 0.1, 0, 0)).toEqual(FULL_VIEW);
    const corner = zoomAt(FULL_VIEW, 4, MAP_W + 500, -500);
    expect(corner).toEqual({ x: MAP_W - MAP_W / 4, y: 0, w: MAP_W / 4 });
  });

  it('pans only as far as the map goes', () => {
    const half = zoomAt(FULL_VIEW, 2, 0, 0);
    expect(panBy(half, 100, 50)).toEqual({ x: 100, y: 50, w: 800 });
    expect(panBy(half, 5000, 5000)).toEqual({ x: 800, y: 450, w: 800 });
    expect(panBy(half, -5, -5)).toEqual(half);
    expect(panBy(FULL_VIEW, 10, 10)).toEqual(FULL_VIEW);
  });

  it('writes a 16:9 viewBox', () => {
    expect(viewBoxOf({ x: 10, y: 20, w: 800 })).toBe('10 20 800 450');
  });
});
