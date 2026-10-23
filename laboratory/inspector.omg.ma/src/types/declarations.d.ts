declare module '*.css' {
  const content: string;
  export default content;
}

declare module 'pdfjs-dist' {
  export const OPS: Record<string, number>;
  
  export interface GlobalWorkerOptionsType {
    workerSrc: string;
  }
  
  export const GlobalWorkerOptions: GlobalWorkerOptionsType;
  
  export function getDocument(options: { data: Uint8Array }): { promise: Promise<PDFDocumentProxy> };
  
  export interface PDFDocumentProxy {
    numPages: number;
    getPage(pageNumber: number): Promise<PDFPageProxy>;
  }
  
  export interface PDFPageProxy {
    getViewport(options: { scale: number }): Viewport;
    getOperatorList(): Promise<{
      fnArray: number[];
      argsArray: any[];
    }>;
    render(options: {
      canvasContext: CanvasRenderingContext2D;
      viewport: Viewport;
    }): { promise: Promise<void> };
  }
  
  export interface Viewport {
    width: number;
    height: number;
    convertToPdfPoint(x: number, y: number): [number, number];
    convertToViewportPoint(x: number, y: number): [number, number];
  }
}
