import { Button, Result } from "antd";
import { Link } from "react-router";

export default function NotFound() {
    return (
        <Result
            status="404"
            title="404"
            subTitle="This page does not exist."
            extra={<Link to="/"><Button type="primary">Home</Button></Link>}
        />
    );
}
