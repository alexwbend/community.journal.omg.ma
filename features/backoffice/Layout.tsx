import { Link, Outlet } from "react-router";

export default function Layout() {
    return (
        <div className="flex h-screen">
            <div className="w-64 bg-neutral-100 flex flex-col gap-4 justify-center p-4">
                <Link to="/backoffice/gazette">
                    gazette
                </Link>
                <Link to="/backoffice/documents">
                    documents
                </Link>
            </div>
            <div className="p-4 grow">
                <Outlet />
            </div>
        </div>
    );
}
