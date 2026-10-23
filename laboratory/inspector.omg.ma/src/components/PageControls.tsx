import { useEffect, useState } from 'react';

interface PageControlsProps {
  currentPage: number;
  totalPages: number;
  onGoToPage: (page: number) => void;
  disabled?: boolean;
}

export function PageControls({ currentPage, totalPages, onGoToPage, disabled }: PageControlsProps) {
  const [draftPage, setDraftPage] = useState('');

  useEffect(() => {
    setDraftPage(currentPage > 0 ? String(currentPage) : '');
  }, [currentPage]);

  const submitPage = () => {
    if (!totalPages) return;
    const parsed = Number.parseInt(draftPage, 10);
    if (Number.isNaN(parsed)) {
      setDraftPage(String(currentPage));
      return;
    }

    const nextPage = Math.min(totalPages, Math.max(1, parsed));
    setDraftPage(String(nextPage));
    onGoToPage(nextPage);
  };

  return (
    <div className="flex items-center gap-2 font-mono text-xs text-(--text1) shrink-0">
      <span className="px-1">
        <span>{currentPage > 0 ? currentPage : '1'}</span>
        <span className="text-(--text2)"> / </span>
        <span>{totalPages > 0 ? totalPages : '–'}</span>
      </span>
      <input
        type="number"
        min={1}
        max={Math.max(1, totalPages)}
        value={draftPage}
        onChange={(e) => setDraftPage(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            submitPage();
          }
        }}
        disabled={disabled || totalPages === 0}
        className="w-16 bg-(--bg2) border border-(--border2) rounded px-1.5 py-0.5 text-right text-(--text1) disabled:opacity-40"
      />
      <button
        onClick={submitPage}
        disabled={disabled || totalPages === 0}
        className="px-2 py-1 bg-(--bg2) border border-(--border2) rounded transition-all duration-100 disabled:opacity-30 disabled:cursor-default hover:not-disabled:bg-(--bg3) hover:not-disabled:border-(--accent) hover:not-disabled:text-(--accent)"
      >
        jump
      </button>
    </div>
  );
}
