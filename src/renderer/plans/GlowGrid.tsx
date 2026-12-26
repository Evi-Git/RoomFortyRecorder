// [RoomFortyRecorder] Cooldown plans: whose raid frames glow, as a grid of the
// raid by class color. Click adds a raider to every line, click again removes
// them from every line; dashed = on some of the lines.
export type GlowLists = Readonly<Record<string, readonly string[]>>;

export type GlowGridProps = {
  /** Each edited line's names (line id -> `glowUnits`, [] when it has none). */
  lists: GlowLists;
  disabled?: boolean;
  /** Only the lines that change, with their whole new list. */
  onChange: (next: Record<string, string[]>) => void;
};

/** Foundation stub: filled in by the items slice. */
const GlowGrid = ({ lists }: GlowGridProps) => {
  void lists;
  return null;
};

export default GlowGrid;
