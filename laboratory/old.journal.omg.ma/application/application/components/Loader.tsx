import { LoadingOutlined } from "@ant-design/icons";
import { Spin } from "antd";

export function Loader() {
  return (
    <div className="h-full flex items-center justify-center">
      <Spin indicator={<LoadingOutlined spin />} size="small" />
    </div>
  );
}
