import { API } from "../../../../services/api";
import { useQuery } from "@tanstack/react-query";
import { Button, Tabs } from "antd";
import { useParams } from "react-router";
import Preview from "./Preview";

export default function Document() {
    const parameters = useParams();

    const query = useQuery({
        queryKey: ["documents"],
        queryFn: () =>
            fetch(
                new URL(`/document/${parameters.identifier}`, API),
            ).then((response) => response.json()),
    });

    return (
        <div className="flex flex-col gap-4">
            <header className="flex items-center justify-between">
                <h1>{query.data.identifier}</h1>
                <div>
                    <Button type="primary">digitize</Button>
                </div>
            </header>
            <Tabs
                items={[
                    {
                        key: "preview",
                        label: "preview",
                        children: <Preview document={query.data} />
                    },
                    {
                        key: "xml",
                        label: "xml",
                    },
                    {
                        key: "details",
                        label: "details",
                    },
                ]}
            />
        </div>
    );
}
