import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import {
  List,
  useDynamicRowHeight,
  type RowComponentProps,
} from "react-window";
import * as pdfjsLib from "pdfjs-dist";
import { Button, ConfigProvider, Form, Select } from "antd";

// Set up the worker - using unpkg CDN with correct path
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

const BASE_URL = "https://omg.trizze.xyz/";

function Marker() {
  return (
    <div className="p-4 prose-sm">
      <h1 className="border-b">issue no. 1</h1>
      <h1>summary</h1>
      <p>
        Lorem Ipsum is simply dummy text of the printing and typesetting
        industry. Lorem Ipsum has been the industry's standard dummy text ever
        since the 1500s, when an unknown printer took a galley of type and
        scrambled it to make a type specimen book. It has survived not only five
        centuries, but also the leap into electronic typesetting, remaining
        essentially unchanged. It was popularised in the 1960s with the release
        of Letraset sheets containing Lorem Ipsum passages, and more recently
        with desktop publishing software like Aldus PageMaker including versions
        of Lorem Ipsum.
      </p>
      <h1>highlights</h1>
      <p>
        <ul>
          <li>Highlight 1</li>
          <li>Highlight 2</li>
          <li>Highlight 3</li>
        </ul>
      </p>
    </div>
  );
}

function Issue({ index, style }: RowComponentProps<any>) {
  const url = new URL(`${index + 1}.pdf`, BASE_URL).toString();
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canvasRefs, setCanvasRefs] = useState<HTMLCanvasElement[]>([]);
  const [numPages, setNumPages] = useState(0);

  useEffect(() => {
    const renderPDF = async () => {
      if (!containerRef.current) return;

      try {
        setLoading(true);
        setError(null);

        // Load the PDF document
        const loadingTask = pdfjsLib.getDocument(url);
        const pdf = await loadingTask.promise;
        const totalPages = pdf.numPages;
        setNumPages(totalPages);

        // Create canvas elements for all pages
        const canvases: HTMLCanvasElement[] = [];
        const containerWidth = containerRef.current.clientWidth;

        // Render all pages
        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
          const page = await pdf.getPage(pageNum);

          // Create a new canvas for this page
          const canvas = document.createElement("canvas");
          const context = canvas.getContext("2d");
          if (!context) continue;

          // Calculate scale to fit the container width
          const viewport = page.getViewport({ scale: 1.0 });
          const scale = containerWidth / viewport.width;
          const scaledViewport = page.getViewport({ scale });

          // Set canvas dimensions
          canvas.height = scaledViewport.height;
          canvas.width = scaledViewport.width;
          canvas.className = "w-full mb-2";

          // Render the page
          const renderContext = {
            canvasContext: context,
            viewport: scaledViewport,
          } as any;
          await page.render(renderContext).promise;

          canvases.push(canvas);
        }

        setCanvasRefs(canvases);
        setLoading(false);
      } catch (err) {
        console.error("Error loading PDF:", err);
        setError(err instanceof Error ? err.message : "Failed to load PDF");
        setLoading(false);
      }
    };

    renderPDF();
  }, [url]);

  // Append canvases to the container
  useEffect(() => {
    if (!containerRef.current || canvasRefs.length === 0) return;

    const container = containerRef.current;
    const canvasContainer = container.querySelector(".canvas-container");
    if (canvasContainer) {
      // Clear existing canvases
      canvasContainer.innerHTML = "";
      // Append all canvases
      canvasRefs.forEach((canvas) => {
        canvasContainer.appendChild(canvas);
      });
    }
  }, [canvasRefs]);

  return (
    <div style={style} className="grid grid-cols-2 bg-white">
      <div ref={containerRef}>
        {loading && (
          <div className="h-screen flex items-center justify-center">
            loading ({numPages} pages)
          </div>
        )}
        {error && <div className="text-red-500">Error: {error}</div>}
        <div className="canvas-container" />
      </div>
      <Marker />
    </div>
  );
}

function Controls() {
  const subjects = [
    { value: "all", label: "All Subjects" },
    { value: "laws", label: "Laws & Legislation" },
    { value: "decrees", label: "Royal Decrees" },
    { value: "appointments", label: "Appointments & Nominations" },
    { value: "regulations", label: "Regulations & Orders" },
    { value: "finance", label: "Finance & Budget" },
    { value: "trade", label: "Trade & Commerce" },
    { value: "education", label: "Education" },
    { value: "health", label: "Health & Social Affairs" },
    { value: "infrastructure", label: "Infrastructure & Public Works" },
    { value: "agriculture", label: "Agriculture & Fisheries" },
    { value: "justice", label: "Justice & Courts" },
    { value: "defense", label: "Defense & Security" },
    { value: "foreign", label: "Foreign Affairs" },
    { value: "environment", label: "Environment" },
    { value: "culture", label: "Culture & Heritage" },
    { value: "labor", label: "Labor & Employment" },
    { value: "energy", label: "Energy & Mining" },
    { value: "transport", label: "Transport & Communications" },
    { value: "tourism", label: "Tourism" },
    { value: "housing", label: "Housing & Urban Planning" },
    { value: "awards", label: "Awards & Honors" },
    { value: "treaties", label: "International Treaties" },
    { value: "announcements", label: "Public Announcements" },
  ];

  return (
    <div>
      <Form title="scanner" layout="vertical">
        <Form.Item label="scope" name={"scope"}>
          <Select
            defaultValue="all"
            showSearch
            placeholder="Search subjects..."
            filterOption={(input, option) =>
              (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
            }
            options={subjects}
          />
        </Form.Item>
        <Form.Item>
          <Button type="primary" block>
            travel
          </Button>
        </Form.Item>
      </Form>
    </div>
  );
}

function Application() {
  const height = useDynamicRowHeight({
    defaultRowHeight: window.innerHeight,
  });

  return (
    <div className="grid grid-cols-3 bg-green-50">
      <div className="p-4 border-e-8 border-green-900 flex flex-col justify-between">
        <header className="flex items-center justify-between mb-32 text-xl gap-2">
          <a href="/" className="flex items-center gap-2">
            <img src="logo.svg" alt="Logo" className="h-10 w-10" />
            <h1>حكومة مغربية مفتوحة</h1>
          </a>
          <span
            className="bg-neutral-500 grow"
            style={{ height: "1px" }}
          ></span>
          <div className="flex items-center gap-1">
            <h2>الأرشيف</h2>
            <span>|</span>
            <h2>الجريدة الرسمية</h2>
          </div>
        </header>
        <div className="space-y-8">
          <Controls />
          <footer className="text-xs">
            © 2025 Open Moroccan Government — all the rights, everyone,
            everytime, everywhere.
          </footer>
        </div>
      </div>
      <div className="col-span-2 h-screen">
        <List
          className="col-span-2 hide-scrollbar"
          rowComponent={Issue}
          rowCount={4870}
          rowHeight={height}
          rowProps={{}}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConfigProvider
      theme={{
        token: {
          colorPrimary: "#006233",
        },
      }}
    >
      <Application />
    </ConfigProvider>
  </StrictMode>
);
