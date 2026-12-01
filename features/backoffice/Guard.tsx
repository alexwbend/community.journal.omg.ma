import { Button, Result, Spin } from "antd";
import { useEffect } from "react";
import { Link, Outlet } from "react-router";
import Center from "../../components/Center";
import { useSession } from "../../services/identity";

// Wraps /backoffice/*: spinner while the session is checked, sign-in when there is none (back to the
// requested URL), 403 without the backoffice role.
export default function Guard() {
    const { client, checking, signedIn, backoffice } = useSession();
    const signedOut = !checking && !signedIn;

    useEffect(() => {
        if (signedOut) {
            client.login({ redirectUri: window.location.href }).catch((error) => console.error("Sign-in error:", error));
        }
    }, [signedOut, client]);

    if (checking || signedOut) {
        return <Center><Spin size="large" /></Center>;
    }
    if (!backoffice) {
        return (
            <Result
                status="403"
                title="403"
                subTitle="Your account does not have access to the backoffice."
                extra={[
                    <Link key="home" to="/"><Button type="primary">Home</Button></Link>,
                    <Button key="out" onClick={() => client.logout({ redirectUri: window.location.origin })}>
                        Sign out
                    </Button>,
                ]}
            />
        );
    }
    return <Outlet />;
}
