import {
    AuditOutlined,
    CodeOutlined,
    ControlOutlined,
    DashboardOutlined,
    DatabaseOutlined,
    DeploymentUnitOutlined,
    ExperimentOutlined,
    FileTextOutlined,
    FlagOutlined,
    MenuFoldOutlined,
    MenuOutlined,
    MenuUnfoldOutlined,
    ReadOutlined,
    SafetyCertificateOutlined,
    TagsOutlined,
} from "@ant-design/icons";
import { Button, Drawer, Menu, type MenuProps } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Outlet, useLocation } from "react-router";
import TopBar from "../../components/shell/TopBar";
import { API } from "../../services/api";

type Item = Required<MenuProps>["items"][number];

// The backoffice's surfaces, grouped by what they work on: the corpus as acquired, the knowledge
// built over it, and the machinery that does the work.
function useNavigation(collapsed: boolean): Item[] {
    const { t } = useTranslation();
    const link = (to: string, key: string, icon: React.ReactNode) => ({
        key: to,
        icon,
        label: <Link to={to}>{t(`backoffice.menu.${key}`)}</Link>,
    });
    const group = (key: string, children: Item[]): Item =>
        collapsed ? { type: "group", key, children } : { type: "group", key, label: t(`backoffice.groups.${key}`), children };
    return [
        link("/backoffice", "overview", <DashboardOutlined />),
        // The registry is the corpus' front door: the document lists behind it (entries, akns) are
        // reached from a row's drawer, not as parallel surfaces. Their routes stay.
        group("corpus", [
            link("/backoffice/registry", "registry", <DatabaseOutlined />),
            link("/backoffice/gazette", "gazette", <ReadOutlined />),
            link("/backoffice/texts", "texts", <FileTextOutlined />),
        ]),
        group("knowledge", [
            link("/backoffice/ontology", "ontology", <TagsOutlined />),
            link("/backoffice/rules", "rules", <AuditOutlined />),
            link("/backoffice/research", "research", <ExperimentOutlined />),
            link("/backoffice/regulatory", "regulatory", <SafetyCertificateOutlined />),
        ]),
        group("operations", [
            link("/backoffice/pipeline", "pipeline", <DeploymentUnitOutlined />),
            link("/backoffice/steering", "steering", <ControlOutlined />),
            link("/backoffice/bench", "bench", <ExperimentOutlined />),
            link("/backoffice/notebooks", "notebooks", <CodeOutlined />),
            link("/backoffice/flags", "flags", <FlagOutlined />),
            {
                key: "orchestrator",
                icon: <ControlOutlined />,
                // Dagu's own UI, proxied by the api; a new tab (see Home).
                label: (
                    <a href={`${API}/backoffice/pipeline`} target="_blank" rel="noopener noreferrer">
                        {t("backoffice.menu.orchestrator")}
                    </a>
                ),
            },
        ]),
    ];
}

const SURFACES = ["registry", "gazette", "entries", "texts", "akns", "ontology", "rules", "research", "regulatory", "pipeline", "steering", "bench", "notebooks", "flags", "documents"];

// The surface a path belongs to, for the menu's highlight: /backoffice/gazette/ar/7559 is the gazette's.
function selected(pathname: string): string {
    const surface = pathname.split("/")[2];
    return surface && SURFACES.includes(surface) ? `/backoffice/${surface}` : "/backoffice";
}

const COLLAPSED = "backoffice.sidebar.collapsed";

export default function Layout() {
    const { t } = useTranslation();
    const { pathname } = useLocation();
    const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED) === "1");
    const [drawer, setDrawer] = useState(false);
    const items = useNavigation(collapsed);
    const drawerItems = useNavigation(false);
    const keys = [selected(pathname)];

    useEffect(() => localStorage.setItem(COLLAPSED, collapsed ? "1" : "0"), [collapsed]);
    useEffect(() => setDrawer(false), [pathname]);

    return (
        <div className="h-screen flex flex-col">
            <TopBar
                label={t("common.backoffice")}
                leading={
                    <Button className="md:!hidden" type="text" icon={<MenuOutlined />} aria-label={t("backoffice.menu.open")} onClick={() => setDrawer(true)} />
                }
            />
            <div className="flex grow min-h-0">
                <aside
                    className={`hidden md:flex flex-col shrink-0 border-e border-[var(--line)] bg-[var(--sunken)] transition-[width] duration-200 ${
                        collapsed ? "w-16" : "w-60"
                    }`}
                >
                    <nav aria-label={t("common.backoffice")} className="grow overflow-y-auto overflow-x-hidden py-3">
                        <Menu mode="inline" inlineCollapsed={collapsed} selectedKeys={keys} items={items} className="!border-e-0" />
                    </nav>
                    <div className={`border-t border-[var(--line)] p-2 flex ${collapsed ? "justify-center" : "justify-end"}`}>
                        <Button
                            type="text"
                            size="small"
                            icon={collapsed ? <MenuUnfoldOutlined className="rtl:-scale-x-100" /> : <MenuFoldOutlined className="rtl:-scale-x-100" />}
                            aria-label={t(collapsed ? "backoffice.menu.expand" : "backoffice.menu.collapse")}
                            onClick={() => setCollapsed((value) => !value)}
                        />
                    </div>
                </aside>
                <Drawer open={drawer} onClose={() => setDrawer(false)} placement="left" size={280} title={t("common.backoffice")} styles={{ body: { padding: 8 } }}>
                    <Menu mode="inline" selectedKeys={keys} items={drawerItems} className="!border-e-0" />
                </Drawer>
                <main className="grow min-w-0 overflow-auto">
                    <div className="mx-auto max-w-[1600px] px-4 md:px-8 py-6 md:py-8 h-full">
                        <Outlet />
                    </div>
                </main>
            </div>
        </div>
    );
}
