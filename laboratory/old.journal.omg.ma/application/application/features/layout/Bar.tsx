import { Link } from "react-router";

export default function Bar() {
  return <div className="bg-neutral-200 shrink-0 flex items-center p-4 gap-6">
    <Link to="/">napkin</Link>
    <nav className="flex gap-4">
      <Link to="/" className="hover:underline">Sources</Link>
      <Link to="/fingerprints" className="hover:underline">Fingerprints</Link>
      <Link to="/workbench" className="hover:underline">workbench</Link>
    </nav>
  </div>;
}
