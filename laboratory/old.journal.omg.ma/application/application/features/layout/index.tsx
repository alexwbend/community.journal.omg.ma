import { Outlet } from "react-router";
import Bar from "./Bar";
import Statistics from "./Statistics";

export default function Layout() {
  return (
    <div className="gap-8 h-full flex flex-col">
      <Bar />
      <div className="grow">
        <Outlet />
      </div>
    </div>
  );
}
