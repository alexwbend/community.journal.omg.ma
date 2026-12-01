import { Button, Result, Space, Spin } from "antd";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import Center from "../../components/Center";
import { useSession } from "../../services/identity";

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
        return <Center><Space><Spin size="large" />{t("common.loading")}</Space></Center>;
    }
    if (!backoffice) {
        return (
            <Result
                status="403"
                title="403"
                subTitle={t("backoffice.guard.forbidden")}
                extra={[
                    <Link key="home" to="/"><Button type="primary">{t("backoffice.guard.home")}</Button></Link>,
                    <Button key="out" onClick={() => client.logout({ redirectUri: window.location.origin })}>
                        {t("backoffice.guard.signOut")}
                    </Button>,
                ]}
            />
        );
    }
    return <Outlet />;
}
