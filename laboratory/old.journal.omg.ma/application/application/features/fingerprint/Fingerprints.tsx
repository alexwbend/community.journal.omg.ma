import { useQuery } from "@tanstack/react-query";
import { Divider, Input, List, Tag, Tooltip } from "antd";
import { Link } from "react-router";
import { Loader } from "../../components/Loader";
import useSetter, { Setter } from "../../components/useSetter";

interface Fingerprint {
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
  percentage: number;
}

type SortOption = "issues" | "symbols";

function Distribution() {
  const query = useQuery({
    queryKey: ["fingerprint", "distribution"],
    queryFn: async () => {
      const url = new URL("/fingerprint/distribution", "http://localhost:1337");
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
          <Tooltip key={item.period} title={`${item.period}: ${item.count} fingerprints (${item.percentage}%)`}>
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

function Header({ search }: { search: Setter<string> }) {
  return (
    <header className="flex items-center justify-between">
      <h1 className="text-4xl">Fingerprints</h1>
      <Input.Search
        size="large"
        className="w-64"
        placeholder="search"
        value={search.value}
        onChange={(e) => search.set(e.target.value)}
        allowClear
      />
    </header>
  );
}

function SortHeader({ sort }: { sort: Setter<SortOption> }) {
  return (
    <List.Item
      extra={
        <div className="flex items-center gap-2">
          <Tag
            className="cursor-pointer"
            color={sort.value === "symbols" ? "blue" : undefined}
            onClick={() => sort.set("symbols")}
          >
            ↕ symbols
          </Tag>
          <Tag
            className="cursor-pointer"
            color={sort.value === "issues" ? "blue" : undefined}
            onClick={() => sort.set("issues")}
          >
            ↕ issues
          </Tag>
          <span className="text-gray-500 text-sm invisible">Dec 19, 2025</span>
        </div>
      }
    >
      <List.Item.Meta
      />
    </List.Item>
  );
}

function FingerprintList({ search, sort }: { search: Setter<string>; sort: Setter<SortOption> }) {
  const query = useQuery({
    queryKey: ["fingerprints", search.value, sort.value],
    queryFn: async () => {
      const url = new URL("/fingerprint", "http://localhost:1337");
      if (search.value) {
        url.searchParams.set("q", search.value);
      }
      url.searchParams.set("sort", sort.value);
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
    <>
      <List<Fingerprint>
        dataSource={query.data?.data ?? []}
        header={<SortHeader sort={sort} />}
        pagination={{
          pageSize: 10,
          total: query.data?.pagination?.total,
          showTotal: (total) => `Total ${total} fingerprints`,
        }}
        renderItem={(fingerprint) => {
        return (
          <List.Item
            extra={
              <div className="flex items-center gap-2">
                <Tag>{fingerprint._count.Symbols} symbols</Tag>
                <Tag>{fingerprint._count.Issues} issues</Tag>
                <span className="text-gray-500 text-sm">
                  {formatDate(fingerprint.createdAt)}
                </span>
              </div>
            }
          >
            <List.Item.Meta
              title={
                <Link
                  to={`/fingerprint/${fingerprint.id}`}
                  className="text-blue-600 hover:underline"
                >
                  Fingerprint #{fingerprint.id}
                </Link>
              }
              description={
                <span className="text-gray-400 text-xs font-mono">
                  {fingerprint.value}
                </span>
              }
            />
          </List.Item>
        );
      }}
    />
    </>
  );
}

export default function Fingerprints() {
  const search = useSetter("");
  const sort = useSetter<SortOption>("issues");

  return (
    <div className="flex flex-col h-full gap-4">
      <Header search={search} />
      <Distribution />
      <Divider />
      <div className="grow">
        <FingerprintList search={search} sort={sort} />
      </div>
    </div>
  );
}
