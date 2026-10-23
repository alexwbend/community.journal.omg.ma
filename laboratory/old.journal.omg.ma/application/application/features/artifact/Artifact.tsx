import { useQuery } from "@tanstack/react-query";
import { Tabs, Tag } from "antd";
import {
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router";
import { Loader } from "../../components/Loader";
import Lineage from "./Lineage";
import Overview from "./Overview";

export interface ArtifactData {
  id: number;
  title: string;
  type?: string;
  status?: string;
  markdown?: string;
  createdAt: string;
  updatedAt: string;
}

function Header({ artifact }: { artifact: ArtifactData }) {
  return (
    <header className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <h1 className="text-3xl font-semibold">{artifact.title}</h1>
        <Tag color="blue">#{artifact.id}</Tag>
      </div>
    </header>
  );
}

export default function Artifact() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const query = useQuery({
    queryKey: ["artifact", id],
    queryFn: async () => {
      const url = new URL(`/artifact/${id}`, "http://localhost:1337");
      return fetch(url).then((response) =>
        response.json()
      ) as Promise<ArtifactData>;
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

  const pathParts = location.pathname.split("/");
  const currentTab = pathParts[3] || "overview";

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "lineage", label: "Lineage" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Header artifact={artifact} />
      <Tabs
        activeKey={currentTab}
        items={tabs}
        onChange={(key) => navigate(`/artifact/${id}/${key}`)}
      />
      <Routes>
        <Route index element={<Overview artifact={artifact} />} />
        <Route path="overview" element={<Overview artifact={artifact} />} />
        <Route path="lineage" element={<Lineage artifact={artifact} />} />
      </Routes>
    </div>
  );
}
