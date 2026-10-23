import { useQuery } from "@tanstack/react-query";
import { Card, Statistic } from "antd";

export default function Statistics() {
  const query = useQuery({
    queryKey: ["stats"],
    queryFn: async () => {
      const url = new URL("/stats", "http://localhost:1337");
      return fetch(url).then((response) => response.json());
    },
  });

  const stats = query.data ?? { issues: 0, artifacts: 0, fingerprints: 0 };

  return (
    <div className="grid grid-cols-3 gap-4">
      <Card>
        <Statistic title="Issues" value={stats.issues} loading={query.isLoading} />
      </Card>
      <Card>
        <Statistic title="Fingerprints" value={stats.fingerprints} loading={query.isLoading} />
      </Card>
      <Card>
        <Statistic title="Artifacts" value={stats.artifacts} loading={query.isLoading} />
      </Card>
    </div>
  );
}
