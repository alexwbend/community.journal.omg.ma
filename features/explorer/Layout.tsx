import { Outlet } from "react-router";
import TopBar from "../../components/shell/TopBar";
import { Footer } from "../site/Layout";

export default function Layout() {
    return (
        <div className="min-h-screen flex flex-col">
            <TopBar />
            <main className="grow w-full px-4 md:px-6 py-8">
                <Outlet />
            </main>
            <Footer />
        </div>
    );
}
