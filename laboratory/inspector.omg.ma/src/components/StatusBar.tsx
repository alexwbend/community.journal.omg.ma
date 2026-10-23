interface StatusBarProps {
  cursorPage: number | null;
  cursorX: number | null;
  cursorY: number | null;
  selectionPage: number | null;
  selectionWidth: number | null;
  selectionHeight: number | null;
}

export function StatusBar({ cursorPage, cursorX, cursorY, selectionPage, selectionWidth, selectionHeight }: StatusBarProps) {
  return (
    <div className="flex items-center gap-3.5 px-3 py-1 border-t border-[var(--border)] text-[10px] font-mono text-[var(--text2)] flex-shrink-0 bg-[var(--bg0)]">
      <span>
        p: <span className="text-[var(--text1)]">{cursorPage ?? '–'}</span>{' '}
        x: <span className="text-[var(--text1)]">{cursorX?.toFixed(1) ?? '–'}</span> y:{' '}
        <span className="text-[var(--text1)]">{cursorY?.toFixed(1) ?? '–'}</span>{' '}
        <span className="text-[var(--text2)] italic">% PDF units</span>
      </span>
      <span>
        {selectionWidth && selectionHeight ? (
          <>
            p: <span className="text-[var(--text1)]">{selectionPage ?? '–'}</span>{' '}
            sel:{' '}
            <span className="text-[var(--text1)]">
              {Math.round(selectionWidth)}×{Math.round(selectionHeight)}px
            </span>
          </>
        ) : (
          'no selection'
        )}
      </span>
    </div>
  );
}
