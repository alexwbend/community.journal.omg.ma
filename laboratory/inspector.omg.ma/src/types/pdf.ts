// PDF.js global types
declare global {
  interface Window {
    pdfjsLib: typeof import('pdfjs-dist');
  }
}

export interface PDFOperator {
  fn: number;
  args: any[];
  bbox: [number, number, number, number] | null;
  index: number;
  pageNum: number;
}

export interface PageMetrics {
  width: number;
  height: number;
}

export interface RenderedPage {
  pageNum: number;
  viewport: Viewport;
  operators: PDFOperator[];
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
  convertToPdfPoint(x: number, y: number): [number, number];
  convertToViewportPoint(x: number, y: number): [number, number];
}

export interface PDFPageProxy {
  getOperatorList(): Promise<{
    fnArray: number[];
    argsArray: any[];
  }>;
  getViewport(options: { scale: number }): Viewport;
  render(options: {
    canvasContext: CanvasRenderingContext2D;
    viewport: Viewport;
  }): { promise: Promise<void> };
}

export interface PDFDocumentProxy {
  numPages: number;
  getPage(pageNumber: number): Promise<PDFPageProxy>;
}

export interface Selection {
  pageNum: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface HoveredOperator {
  pageNum: number;
  index: number;
}

export interface OperatorMetadata {
  pdf: string;
  cat: string;
  desc: string;
  fmt: (args: any[]) => string;
}

export type FilterMode = 'sel' | 'all';
