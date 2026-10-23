import { useQuery } from "@tanstack/react-query";
import { Divider, Input, List as LIST, Tag, Tooltip } from "antd";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { Link } from "react-router";
import { Loader } from "../../components/Loader";
import useSetter, { Setter } from "../../components/useSetter";
import Statistics from "../layout/Statistics";

dayjs.extend(relativeTime);

interface Artifact {
  id: number;
  number: string;
  date: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  fingerprint?: number;
}

interface DistributionData {
  period: string;
  count: number;
}

function Distribution() {
  const query = useQuery({
    queryKey: ["issue", "distribution"],
    queryFn: async () => {
      const url = new URL("/issue/distribution", "http://localhost:1337");
      return fetch(url).then((response) => response.json());
    },
  });

  if (query.isLoading || !query.data?.data?.length) {
    return null;
  }

  const data: DistributionData[] = query.data.data;
  const maxCount = Math.max(...data.map((d) => d.count));
  const firstYear = data[0]?.period;
  const lastYear = data[data.length - 1]?.period;

  return (
    <div className="w-full">
      <div className="h-16 flex items-end gap-px">
        {data.map((item) => (
          <Tooltip key={item.period} title={`${item.period}: ${item.count} issues`}>
            <div
              className="flex-1 bg-blue-500 hover:bg-blue-600 transition-colors"
              style={{ height: `${(item.count / maxCount) * 100}%` }}
            />
          </Tooltip>
        ))}
      </div>
      <div className="flex justify-between text-xs text-gray-500 mt-1">
        <span>{firstYear}</span>
        <span>{lastYear}</span>
      </div>
    </div>
  );
}

function Header({ search }: { search: Setter<string> }) {
  return (
    <header className="flex items-center justify-between">
      <h1 className="text-4xl">Sources</h1>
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

function List({ search }: { search: Setter<string> }) {
  const query = useQuery({
    queryKey: ["artifacts", search.value],
    queryFn: async () => {
      const url = new URL("/issue", "http://localhost:1337");
      if (search.value) {
        url.searchParams.set("q", search.value);
      }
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
    <LIST<Artifact>
      dataSource={query.data?.data ?? []}
      pagination={{
        pageSize: 10,
        total: query.data?.pagination?.total,
        showTotal: (total) => `Total ${total} items`,
      }}
      renderItem={(artifact) => (
        <LIST.Item
          extra={
            <div className="flex items-center gap-2">
              {artifact.fingerprint && (
                <Tag color="blue">#{artifact.fingerprint}</Tag>
              )}
              <span className="text-gray-500 text-sm">
                {formatDate(artifact.date)}
              </span>
              <span className="text-gray-400 text-xs">
                {dayjs(artifact.createdAt).fromNow()}
              </span>
            </div>
          }
        >
          <LIST.Item.Meta
            title={
              <Link
                to={`/source/${artifact.number}`}
                className="text-blue-600 hover:underline"
              >
                Issue #{artifact.number}
              </Link>
            }
            description={
              <a
                href={artifact.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-gray-400 text-xs hover:underline"
              >
                {artifact.url}
              </a>
            }
          />
        </LIST.Item>
      )}
    />
  );
}

export default function Sources() {
  const search = useSetter("");

  return (
    <div className="flex flex-col h-full gap-4">
      <Statistics />
      <Header search={search} />
      <Distribution />
      <Divider />
      <div className="grow">
        <List search={search} />
      </div>
    </div>
  );
}
