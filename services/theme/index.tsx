import { ConfigProvider } from "antd";
import type { PropsWithChildren } from "react";

import english from "antd/lib/locale/en_US";

export default function ThemeProvider(properties: PropsWithChildren) {
  return (
    <ConfigProvider
      locale={english}
      componentSize="small"
      theme={{
        token: {
          borderRadius: 2,
          colorPrimary: "black",
        },
      }}
    >
      {properties.children}
    </ConfigProvider>
  );
}
