import { Button } from "antd";
import { Link, Outlet, useLocation } from "react-router";
import { useSession } from "../../services/identity";

export default function Layout() {
    const { client, identity, signedIn, backoffice } = useSession();
    const location = useLocation();
    const name = (identity as { name?: string; preferred_username?: string } | null | undefined);

    return (
        <div className="min-h-screen flex flex-col">
            <header className="flex items-center justify-between gap-4 p-4 border-b border-neutral-200">
                <div className="flex items-center gap-6">
                    <span className="font-bold">journal.omg.ma</span>
                    <Link to="/">home</Link>
                    <Link to="/explorer">explorer</Link>
                </div>
                <div className="flex items-center gap-4">
                    {backoffice && <Link to="/backoffice">backoffice</Link>}
                    {signedIn ? (
                        <>
                            <span>{name?.name ?? name?.preferred_username}</span>
                            <Button onClick={() => client.logout({ redirectUri: window.location.origin })}>
                                sign out
                            </Button>
                        </>
                    ) : (
                        <Button onClick={() => client.login({ redirectUri: window.location.origin + location.pathname + location.search })}>
                            sign in
                        </Button>
                    )}
                </div>
            </header>
            <main className="p-4 grow">
                <Outlet />
            </main>
        </div>
    );
}
