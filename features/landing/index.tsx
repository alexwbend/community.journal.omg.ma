import { Link } from "react-router";
import { API } from "../../services/api";

// Placeholder: the real landing page is another workload.
export default function Landing() {
    return (
        <main className="max-w-2xl mx-auto p-8 flex flex-col gap-4">
            <h1 className="text-3xl">journal.omg.ma</h1>
            <p>
                Morocco's Bulletin officiel turned into structured, machine-readable legislation: every text since
                1912, in Arabic and French, following Akoma Ntoso.
            </p>
            <div className="flex gap-4">
                <Link to="/explorer">Explorer</Link>
                <a href={`${API}/openapi.yaml`}>API documentation</a>
            </div>
        </main>
    );
}
