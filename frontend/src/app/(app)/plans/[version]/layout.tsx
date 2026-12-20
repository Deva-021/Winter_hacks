// The static host rewrites real links to this shell. Resolve the path on mount.
export function generateStaticParams() { return [{ version: "view" }]; }
export default function Layout({children}:{children:React.ReactNode}) { return children; }
