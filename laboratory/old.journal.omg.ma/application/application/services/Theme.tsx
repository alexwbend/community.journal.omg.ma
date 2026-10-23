import { ConfigProvider } from "antd";
import type { PropsWithChildren } from "react";
import english from "antd/locale/en_US";

export default function ThemeProvider(properties: PropsWithChildren) {
  return (
    <ConfigProvider
      locale={english}
      theme={{
        token: {
          colorPrimary: "#000",
          borderRadius: 3,
        },
      }}
      componentSize="small"
    >
      {properties.children}
    </ConfigProvider>
  );
}
