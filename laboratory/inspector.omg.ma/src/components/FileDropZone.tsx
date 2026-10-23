import { useState, useRef, useCallback } from 'react';

interface FileDropZoneProps {
  onFileSelect: (file: File) => void;
  filename: string | null;
}

export function FileDropZone({ onFileSelect, filename }: FileDropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleClick = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file && file.name.endsWith('.pdf')) {
        onFileSelect(file);
      }
    },
    [onFileSelect]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files[0];
      if (file && file.name.endsWith('.pdf')) {
        onFileSelect(file);
      }
    },
    [onFileSelect]
  );

  return (
    <>
      <div
        onClick={handleClick}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`
          flex-1 flex items-center gap-2 px-3 py-1.5 bg-[var(--bg2)] border border-dashed rounded-md cursor-pointer transition-all duration-150 min-w-0 text-xs
          ${isDragging ? 'border-[var(--accent)] bg-[rgba(137,180,250,0.05)]' : 'border-[var(--border2)] hover:border-[var(--accent)] hover:bg-[rgba(137,180,250,0.05)]'}
        `}
        style={{
          backgroundColor: isDragging ? 'rgba(137, 180, 250, 0.05)' : 'var(--bg2)',
          borderColor: isDragging ? 'var(--accent)' : 'var(--border2)',
        }}
      >
        <span className="text-base flex-shrink-0">📄</span>
        {!filename ? (
          <span className="text-[var(--text2)] truncate">Drop a PDF here or click to open</span>
        ) : null}
        {filename ? <span className="text-[var(--text1)] truncate">{filename}</span> : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf"
        onChange={handleFileChange}
        className="hidden"
      />
    </>
  );
}
