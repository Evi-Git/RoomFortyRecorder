/** The muted label row at the top of a report section card. */
const ColumnHeader = ({
  cols,
}: {
  cols: { label: string; className: string }[];
}) => (
  <div
    aria-hidden="true"
    className="flex items-center gap-x-2 border-b border-panel-line px-3 py-1.5 text-[13px] font-medium text-foreground"
  >
    <span className="w-[14px] shrink-0" />
    {cols.map((col) => (
      <span key={col.label} className={col.className}>
        {col.label}
      </span>
    ))}
  </div>
);

export default ColumnHeader;
