import { useState, useCallback, useEffect, useRef } from 'react';
import type { PageMetrics, PDFDocumentProxy, PDFOperator, RenderedPage } from '../types/pdf';
import { analyzeOperators, setOPS } from '../utils/pdfOperators';

export interface UsePDFReturn {
  pdfDoc: PDFDocumentProxy | null;
  numPages: number;
  scale: number;
  pageMetrics: Record<number, PageMetrics>;
  pageStates: Record<number, RenderedPage>;
  loading: boolean;
  error: string | null;
  loadPDF: (data: Uint8Array) => Promise<void>;
  setScale: (scale: number) => void;
  renderPage: (pageNum: number, canvas: HTMLCanvasElement) => Promise<RenderedPage | null>;
}

export function usePDF(): UsePDFReturn {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScaleState] = useState(1);
  const [pageMetrics, setPageMetrics] = useState<Record<number, PageMetrics>>({});
  const [pageStates, setPageStates] = useState<Record<number, RenderedPage>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const layoutVersionRef = useRef(0);
  const pageStatesRef = useRef<Record<number, RenderedPage>>({});

  useEffect(() => {
    pageStatesRef.current = pageStates;
  }, [pageStates]);

  // Initialize PDF.js OPS
  useEffect(() => {
    if (window.pdfjsLib && window.pdfjsLib.OPS) {
      setOPS(window.pdfjsLib.OPS);
    }
  }, []);

  const buildPageMetrics = useCallback(async (doc: PDFDocumentProxy, targetScale: number) => {
    const entries = await Promise.all(
      Array.from({ length: doc.numPages }, async (_, index) => {
        const pageNum = index + 1;
        const page = await doc.getPage(pageNum);
        const viewport = page.getViewport({ scale: targetScale });
        return [pageNum, { width: viewport.width, height: viewport.height }] as const;
      })
    );

    return Object.fromEntries(entries) as Record<number, PageMetrics>;
  }, []);

  const loadPDF = useCallback(async (data: Uint8Array) => {
    if (!window.pdfjsLib) {
      setError('PDF.js not loaded');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const doc = await window.pdfjsLib.getDocument({ data }).promise;
      setPdfDoc(doc);
      setNumPages(doc.numPages);
      setPageMetrics({});
      setPageStates({});
    } catch (err: any) {
      setError(err.message || 'Failed to load PDF');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!pdfDoc) {
      setPageMetrics({});
      setPageStates({});
      setLoading(false);
      return;
    }

    const version = ++layoutVersionRef.current;
    let cancelled = false;

    setLoading(true);
    setError(null);
    setPageMetrics({});
    setPageStates({});

    void (async () => {
      try {
        const metrics = await buildPageMetrics(pdfDoc, scale);
        if (cancelled || version !== layoutVersionRef.current) {
          return;
        }
        setPageMetrics(metrics);
      } catch (err: any) {
        if (!cancelled) {
          setError(err.message || 'Failed to prepare PDF pages');
        }
      } finally {
        if (!cancelled && version === layoutVersionRef.current) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [buildPageMetrics, pdfDoc, scale]);

  const renderPage = useCallback(
    async (pageNum: number, canvas: HTMLCanvasElement) => {
      if (!pdfDoc || !window.pdfjsLib) return;

      try {
        const version = layoutVersionRef.current;
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale });

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Could not get canvas context');

        await page.render({ canvasContext: ctx, viewport }).promise;

        const cachedPage = pageStatesRef.current[pageNum];
        let operators: PDFOperator[];

        if (cachedPage?.operators.length) {
          operators = cachedPage.operators;
        } else {
          const opList = await page.getOperatorList();
          operators = analyzeOperators(pageNum, opList.fnArray, opList.argsArray, viewport, window.pdfjsLib.OPS);
        }

        const renderedPage: RenderedPage = {
          pageNum,
          viewport,
          operators,
          width: viewport.width,
          height: viewport.height,
        };

        if (version === layoutVersionRef.current) {
          setPageStates((prev) => {
            const existing = prev[pageNum];
            if (
              existing &&
              existing.width === renderedPage.width &&
              existing.height === renderedPage.height &&
              existing.operators === renderedPage.operators
            ) {
              return prev;
            }
            return { ...prev, [pageNum]: renderedPage };
          });
        }

        return renderedPage;
      } catch (err: any) {
        setError(err.message || 'Failed to render page');
        return null;
      }
    },
    [pdfDoc, scale]
  );

  const setScale = useCallback((newScale: number) => {
    setScaleState(newScale);
  }, []);

  return {
    pdfDoc,
    numPages,
    scale,
    pageMetrics,
    pageStates,
    loading,
    error,
    loadPDF,
    setScale,
    renderPage,
  };
}
