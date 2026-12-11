/**
 * [RoomFortyRecorder] Atmospheric Glass layer 1: the colorway's fixed
 * radial washes behind the whole window (theme/theme.css `.ambient-layer`).
 * Strength follows `data-glass` (Rich 1, Subtle 0.55, Solid off). Mount once.
 */
export default function AmbientLayer() {
  return <div className="ambient-layer" aria-hidden="true" />;
}
