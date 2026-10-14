import type { PropsWithChildren } from "react";

export default function Center(properties: PropsWithChildren) {
    return <div className="flex items-center justify-center h-full w-full">
        {properties.children}
    </div>
}