interface ZoomControlsProps {
  scale: number;
  onChange: (scale: number) => void;
}

export function ZoomControls({ scale, onChange }: ZoomControlsProps) {
  return (
    <div className="flex items-center gap-1.5 flex-shrink-0">
      <select
        value={scale}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="bg-[var(--bg2)] border border-[var(--border2)] rounded px-1.5 py-0.5 text-xs font-mono text-[var(--text1)] cursor-pointer"
      >
        <option value={0.5}>50%</option>
        <option value={0.75}>75%</option>
        <option value={1}>100%</option>
        <option value={1.25}>125%</option>
        <option value={1.5}>150%</option>
        <option value={2}>200%</option>
      </select>
    </div>
  );
}
