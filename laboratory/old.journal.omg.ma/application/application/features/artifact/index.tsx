import { useQuery } from "@tanstack/react-query";
import { List as LIST } from "antd";
import { Link } from "react-router";
import { Loader } from "../../components/Loader";
import type { Setter } from "../../components/useSetter";

interface Artifact {
  id: number;
  number: string;
  title: string;
  date: string;
  url: string;
  createdAt: string;
  updatedAt: string;
}

function List() {
  const query = useQuery({
    queryKey: ["artifacts"],
    queryFn: async () => {
      return {
        data: [
          {
            id: 1,
            number: "7463",
            title: "Official Bulletin #7463",
            date: "2025-12-07T23:00:00.000Z",
            url: "https://www.sgg.gov.ma/BO/AR/3111/2025/BO_7463_Ar.pdf",
            createdAt: "2025-12-14T20:45:53.009Z",
            updatedAt: "2025-12-16T01:11:12.817Z",
          },
          {
            id: 2,
            number: "7462",
            title: "Official Bulletin #7462",
            date: "2025-12-03T23:00:00.000Z",
            url: "https://www.sgg.gov.ma/BO/AR/3111/2025/BO_7462_Ar.pdf",
            createdAt: "2025-12-14T20:45:53.011Z",
            updatedAt: "2025-12-16T00:29:25.745Z",
          },
          {
            id: 3,
            number: "7461",
            title: "Official Bulletin #7461",
            date: "2025-11-30T23:00:00.000Z",
            url: "https://www.sgg.gov.ma/BO/AR/3111/2025/BO_7461_Ar.pdf",
            createdAt: "2025-12-14T20:45:53.012Z",
            updatedAt: "2025-12-15T01:05:09.392Z",
          },
          {
            id: 4,
            number: "7460",
            title: "Official Bulletin #7460",
            date: "2025-11-26T23:00:00.000Z",
            url: "https://www.sgg.gov.ma/BO/AR/3111/2025/BO_7460_Ar.pdf",
            createdAt: "2025-12-14T20:45:53.013Z",
            updatedAt: "2025-12-14T20:58:48.688Z",
          },
        ],
        pagination: {
          page: 1,
          limit: 10,
          total: 4,
          pages: 1,
        },
      };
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
            <span className="text-gray-500 text-sm">
              {formatDate(artifact.date)}
            </span>
          }
        >
          <LIST.Item.Meta
            title={
              <Link
                to={`/artifact/${artifact.id}`}
                className="text-blue-600 hover:underline"
              >
                {artifact.title}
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

export default function Artifacts() {
  return <List />;
}
