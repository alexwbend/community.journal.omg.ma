import { FileDropZone } from './FileDropZone';
import { PageControls } from './PageControls';
import { ZoomControls } from './ZoomControls';
import { BoundingBoxToggle } from './BoundingBoxToggle';

interface HeaderProps {
  filename: string | null;
  onFileSelect: (file: File) => void;
  currentPage: number;
  totalPages: number;
  onGoToPage: (page: number) => void;
  scale: number;
  onScaleChange: (scale: number) => void;
  showAllBboxes: boolean;
  onToggleBboxes: () => void;
  disabled?: boolean;
}

export function Header({
  filename,
  onFileSelect,
  currentPage,
  totalPages,
  onGoToPage,
  scale,
  onScaleChange,
  showAllBboxes,
  onToggleBboxes,
  disabled,
}: HeaderProps) {
  return (
    <header className="flex items-center gap-3 px-3.5 py-2 bg-[var(--bg1)] border-b border-[var(--border)] flex-shrink-0 z-10">
      {/* Logo */}
      <div className="font-mono text-[13px] font-semibold text-[var(--accent)] tracking-wide whitespace-nowrap">
        PDF<span className="text-[var(--text2)] font-light">/</span>inspector
      </div>

      {/* File Drop Zone */}
      <FileDropZone onFileSelect={onFileSelect} filename={filename} />

      {/* Page Controls */}
      <PageControls
        currentPage={currentPage}
        totalPages={totalPages}
        onGoToPage={onGoToPage}
        disabled={disabled}
      />

      {/* Zoom Controls */}
      <ZoomControls scale={scale} onChange={onScaleChange} />

      {/* Bounding Box Toggle */}
      <BoundingBoxToggle 
        showAllBboxes={showAllBboxes} 
        onToggle={onToggleBboxes}
        disabled={disabled}
      />

      {/* Tip */}
      <span className="text-[11px] text-[var(--text2)] flex-shrink-0">drag to select</span>
    </header>
  );
}
