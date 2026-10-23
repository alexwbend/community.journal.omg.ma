import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { List, Progress, Tabs, Tag } from "antd";
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router";
import { Loader } from "../../components/Loader";
import Viewer, { type Fragment, type SymbolInfo } from "./Viewer";
import Details from "./Details";
import Entities, { type TableGroup } from "./Entities";
import Artifacts from "../artifact";

interface AnalysisItem {
  id: number;
  chars: number;
  percentage: number;
  Symbol: {
    id: number;
    value: string;
    semantic?: string | null;
  };
}

export interface Artifact {
  id: number;
  number: string;
  date: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  fingerprint?: number;
  fragments?: Fragment[];
  entities?: TableGroup[] | null;
  Analysis?: AnalysisItem[];
}

function Header({ artifact }: { artifact: Artifact }) {
  const fragmentCount = artifact.fragments?.length ?? 0;
  const pageCount = fragmentCount > 0
    ? new Set(artifact.fragments!.map((f) => f.page)).size
    : 0;

  return (
    <header className="flex items-center justify-between">
      <h1 className="text-3xl font-semibold">Issue #{artifact.number}</h1>
      <div className="flex gap-2">
        {fragmentCount > 0 && <Tag color="blue">{fragmentCount} fragments</Tag>}
        {pageCount > 0 && <Tag color="green">{pageCount} pages</Tag>}
      </div>
    </header>
  );
}

function buildMarkdown(fragments: Fragment[], symbolInfo: Record<string, SymbolInfo>): string {
  // Re-sort fragments for 2-column RTL layout:
  // For each page, split into right column (x >= midpoint) and left column (x < midpoint).
  // Right column is read first in Arabic RTL, then left column.
  // Within each column sort top→bottom (y descending in PDF coords).
  const sorted = [...fragments].sort((a, b) => {
    if (a.page !== b.page) return a.page - b.page;
    // Determine page midpoint from pageHeight aspect (assume A4: ~595pt wide)
    // Use x of each fragment relative to half of the widest x seen per page.
    // Simpler: use a fixed midpoint of 297 (half of 595pt A4 width).
    const MID = 297;
    const aRight = a.state.x >= MID;
    const bRight = b.state.x >= MID;
    if (aRight !== bRight) return aRight ? -1 : 1; // right column first
    return b.state.y - a.state.y; // top to bottom within column
  });

  // Group consecutive fragments sharing the same symbol into text blocks
  const blocks: { symbol: string; texts: string[] }[] = [];
  for (const f of sorted) {
    const last = blocks[blocks.length - 1];
    if (last && last.symbol === f.symbol) {
      last.texts.push(f.text);
    } else {
      blocks.push({ symbol: f.symbol, texts: [f.text] });
    }
  }

  const lines: string[] = [];
  for (const block of blocks) {
    const semantic = symbolInfo[block.symbol]?.semantic;
    if (!semantic) continue;
    const text = block.texts.join(" ").trim();
    if (!text) continue;
    switch (semantic) {
      case "heading1": lines.push(`# ${text}`, ""); break;
      case "heading2": lines.push(`## ${text}`, ""); break;
      case "heading3": lines.push(`### ${text}`, ""); break;
      case "heading4": lines.push(`#### ${text}`, ""); break;
      case "heading5": lines.push(`##### ${text}`, ""); break;
      case "heading6": lines.push(`###### ${text}`, ""); break;
      case "paragraph": lines.push(text, ""); break;
      case "list-item": lines.push(`- ${text}`); break;
      case "code-block": lines.push("```", text, "```", ""); break;
    }
  }
  return lines.join("\n");
}

function Overview({ artifact }: { artifact: Artifact }) {
  const [symbolInfo, setSymbolInfo] = useState<Record<string, SymbolInfo>>(() => {
    const map: Record<string, SymbolInfo> = {};
    for (const f of artifact.fragments ?? []) {
      if (!map[f.symbol]) map[f.symbol] = { semantic: f.symbolSemantic ?? null };
    }
    return map;
  });

  const handleSemanticChange = useCallback((symbolValue: string, semantic: string | null) => {
    setSymbolInfo((prev) => ({ ...prev, [symbolValue]: { semantic } }));
  }, []);

  const markdown = useMemo(
    () => buildMarkdown(artifact.fragments ?? [], symbolInfo),
    [artifact.fragments, symbolInfo]
  );

  return (
    <div className="flex gap-4">
      <Viewer
        artifact={artifact}
        fingerprint={artifact.fingerprint}
        symbolInfo={symbolInfo}
        onSemanticChange={handleSemanticChange}
        entities={artifact.entities}
      />
      <div className="grow">
        <Details artifact={artifact} markdown={markdown} />
      </div>
    </div>
  );
}

function Analysis({ artifact }: { artifact: Artifact }) {
  const analysis = artifact.Analysis ?? [];
  
  if (analysis.length === 0) {
    return <div className="text-gray-500">No analysis data available</div>;
  }

  // Sort by percentage descending
  const sorted = [...analysis].sort((a, b) => b.percentage - a.percentage);

  return (
    <List
      dataSource={sorted}
      renderItem={(item) => {
        const [font, size] = item.Symbol.value.split("|");
        return (
          <List.Item
            extra={
              <div className="flex items-center gap-4 w-64">
                <Progress 
                  percent={item.percentage} 
                  size="small" 
                  format={(pct) => `${pct}%`}
                />
              </div>
            }
          >
            <List.Item.Meta
              title={<span className="font-mono">{font}</span>}
              description={
                <span className="text-gray-500">
                  Size: {size} · {item.chars.toLocaleString()} chars
                </span>
              }
            />
          </List.Item>
        );
      }}
    />
  );
}

export default function Source() {
  const { number } = useParams<{ number: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  // Determine active tab from current path
  const pathParts = location.pathname.split("/");
  const activeTab = pathParts[pathParts.length - 1] || "overview";

  const query = useQuery({
    queryKey: ["artifact", number],
    queryFn: async () => {
      const url = new URL(`/issue/${number}`, "http://localhost:1337");
      return fetch(url).then((response) =>
        response.json()
      ) as Promise<Artifact>;
    },
  });

  if (query.isLoading) {
    return <Loader />;
  }

  if (query.isError) {
    return (
      <div className="p-4 text-red-500">
        Error loading artifact: {query.error?.message}
      </div>
    );
  }

  const artifact = query.data;
  if (!artifact) {
    return <div className="p-4">Artifact not found</div>;
  }

  return (
    <div className="flex flex-col gap-4">
      <Header artifact={artifact} />
      <Tabs
        activeKey={activeTab}
        onChange={(key) => navigate(`/source/${number}/${key}`)}
        items={[
          {
            label: "overview",
            key: "overview",
          },
          {
            label: artifact.entities?.length
              ? `entities (${artifact.entities.length})`
              : "entities",
            key: "entities",
          },
          {
            label: "analysis",
            key: "analysis",
          },
          {
            label: "artifacts",
            key: "artifacts",
          },
        ]}
      />
      <Routes>
        <Route path="/" element={<Navigate to="overview" replace />} />
        <Route path="/overview" element={<Overview artifact={artifact} />} />
        <Route path="/entities" element={<Entities entities={artifact.entities} />} />
        <Route path="/analysis" element={<Analysis artifact={artifact} />} />
        <Route path="/artifacts" element={<Artifacts />} />
      </Routes>
    </div>
  );
}
