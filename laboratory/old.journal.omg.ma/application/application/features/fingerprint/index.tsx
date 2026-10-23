import { useQuery } from "@tanstack/react-query";
import { List, Tabs, Tag, Tooltip } from "antd";
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router";
import { Loader } from "../../components/Loader";

interface Issue {
  id: number;
  number: string;
  date: string;
  url: string;
}

interface Symbol {
  id: number;
  value: string;
}

interface FingerprintData {
  id: number;
  value: string;
  createdAt: string;
  updatedAt: string;
  _count: {
    Issues: number;
    Symbols: number;
  };
}

interface DistributionData {
  period: string;
  count: number;
  total: number;
  percentage: number;
}

function Distribution({ fingerprintId }: { fingerprintId: string }) {
  const query = useQuery({
    queryKey: ["fingerprint", fingerprintId, "distribution"],
    queryFn: async () => {
      const url = new URL(`/fingerprint/${fingerprintId}/distribution`, "http://localhost:1337");
      return fetch(url).then((response) => response.json());
    },
  });

  if (query.isLoading || !query.data?.data?.length) {
    return null;
  }

  const data: DistributionData[] = query.data.data;
  const total = query.data.total;
  const maxCount = Math.max(...data.map((d) => d.count));
  const firstYear = data[0]?.period;
  const lastYear = data[data.length - 1]?.period;

  return (
    <div className="w-full">
      <div className="h-16 flex items-end gap-px">
        {data.map((item) => (
          <Tooltip key={item.period} title={`${item.period}: ${item.count} issues (${item.percentage}%)`}>
            <div
              className="flex-1 bg-blue-500 hover:bg-blue-600 transition-colors"
              style={{ height: `${(item.count / maxCount) * 100}%` }}
            />
          </Tooltip>
        ))}
      </div>
      <div className="flex justify-between text-xs text-gray-500 mt-1">
        <span>{firstYear}</span>
        <span>Total: {total}</span>
        <span>{lastYear}</span>
      </div>
    </div>
  );
}

function Header({ fingerprint }: { fingerprint: FingerprintData }) {
  return (
    <header className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <h1 className="text-3xl font-semibold">Fingerprint</h1>
        <Tag color="blue">#{fingerprint.id}</Tag>
      </div>
      <div className="flex gap-2">
        <Tag>{fingerprint._count?.Symbols ?? 0} symbols</Tag>
        <Tag>{fingerprint._count?.Issues ?? 0} issues</Tag>
      </div>
    </header>
  );
}

function Issues({ fingerprintId }: { fingerprintId: string }) {
  const query = useQuery({
    queryKey: ["fingerprint", fingerprintId, "issues"],
    queryFn: async () => {
      const url = new URL(`/fingerprint/${fingerprintId}/issues`, "http://localhost:1337");
      return fetch(url).then((response) => response.json());
    },
  });

  if (query.isLoading) {
    return <Loader />;
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  return (
    <List<Issue>
      dataSource={query.data?.data ?? []}
      pagination={{
        pageSize: 10,
        total: query.data?.pagination?.total,
        showTotal: (total) => `Total ${total} issues`,
      }}
      renderItem={(issue) => (
        <List.Item
          extra={
            <span className="text-gray-500 text-sm">
              {formatDate(issue.date)}
            </span>
          }
        >
          <List.Item.Meta
            title={
              <Link
                to={`/source/${issue.number}`}
                className="text-blue-600 hover:underline"
              >
                Issue #{issue.number}
              </Link>
            }
            description={
              <a
                href={issue.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-gray-400 text-xs hover:underline"
              >
                {issue.url}
              </a>
            }
          />
        </List.Item>
      )}
    />
  );
}

function Symbols({ fingerprintId }: { fingerprintId: string }) {
  const query = useQuery({
    queryKey: ["fingerprint", fingerprintId, "symbols"],
    queryFn: async () => {
      const url = new URL(`/fingerprint/${fingerprintId}/symbols`, "http://localhost:1337");
      return fetch(url).then((response) => response.json());
    },
  });

  if (query.isLoading) {
    return <Loader />;
  }

  return (
    <List<Symbol>
      dataSource={query.data?.data ?? []}
      pagination={{
        pageSize: 10,
        total: query.data?.pagination?.total,
        showTotal: (total) => `Total ${total} symbols`,
      }}
      renderItem={(symbol) => (
        <List.Item>
          <span className="font-mono">{symbol.value}</span>
        </List.Item>
      )}
    />
  );
}

export default function Fingerprint() {
  const { identifer } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const pathParts = location.pathname.split("/");
  const activeTab = pathParts[pathParts.length - 1] || "issues";

  const query = useQuery({
    queryKey: ["fingerprint", identifer],
    queryFn: async () => {
      const url = new URL(`/fingerprint/${identifer}`, "http://localhost:1337");
      return fetch(url).then((response) => response.json()) as Promise<FingerprintData>;
    },
  });

  if (query.isLoading) {
    return <Loader />;
  }

  if (query.isError) {
    return (
      <div className="p-4 text-red-500">
        Error loading fingerprint: {query.error?.message}
      </div>
    );
  }

  const fingerprint = query.data;
  if (!fingerprint) {
    return <div className="p-4">Fingerprint not found</div>;
  }

  return (
    <div className="flex flex-col gap-4">
      <Header fingerprint={fingerprint} />
      <Distribution fingerprintId={identifer!} />
      <Tabs
        activeKey={activeTab}
        onChange={(key) => navigate(`/fingerprint/${identifer}/${key}`)}
        items={[
          {
            label: "Issues",
            key: "issues",
          },
          {
            label: "Symbols",
            key: "symbols",
          },
        ]}
      />
      <Routes>
        <Route path="/" element={<Navigate to="issues" replace />} />
        <Route path="/issues" element={<Issues fingerprintId={identifer!} />} />
        <Route path="/symbols" element={<Symbols fingerprintId={identifer!} />} />
      </Routes>
    </div>
  );
}