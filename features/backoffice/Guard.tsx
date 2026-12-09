import { Button, Result, Spin } from "antd";
import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import TopBar from "../../components/shell/TopBar";
import { useSession } from "../../services/identity";

// The bar stays over every state of the gate, so an account without the role still sees who it
// is signed in as and can switch account or leave.
function Frame({ children }: { children: ReactNode }) {
    const { t } = useTranslation();
    return (
        <div className="min-h-screen flex flex-col">
            <TopBar label={t("common.backoffice")} />
            <main className="grow flex items-center justify-center p-6">{children}</main>
        </div>
    );
}

// Wraps /backoffice/*: spinner while the session is checked, sign-in when there is none (back to the
// requested URL), 403 without the backoffice role.
export default function Guard() {
    const { t } = useTranslation();
    const { client, checking, signedIn, backoffice } = useSession();
    const signedOut = !checking && !signedIn;

    useEffect(() => {
        if (signedOut) {
            client.login({ redirectUri: window.location.href }).catch((error) => console.error("Sign-in error:", error));
        }
    }, [signedOut, client]);

    if (checking || signedOut) {
        return (
            <Frame>
                <Spin size="large" description={t("common.loading")} />
            </Frame>
        );
    }
    if (!backoffice) {
        return (
            <Frame>
                <Result
                    status="403"
                    title={t("backoffice.guard.title")}
                    subTitle={t("backoffice.guard.forbidden")}
                    extra={[
                        <Link key="home" to="/"><Button type="primary">{t("backoffice.guard.home")}</Button></Link>,
                        <Button key="out" onClick={() => client.logout({ redirectUri: window.location.href })}>
                            {t("backoffice.guard.switch")}
                        </Button>,
                    ]}
                />
            </Frame>
        );
    }
    return <Outlet />;
}
