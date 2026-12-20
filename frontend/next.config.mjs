/** @type {import('next').NextConfig} */
const isLocal = process.env.NEXT_PUBLIC_API_MODE !== "aws";
if (process.env.WARMSEAT_STATIC === "1" && isLocal) {
  throw new Error("Static hosting requires NEXT_PUBLIC_API_MODE=aws");
}

const nextConfig = {
  distDir: process.env.WARMSEAT_NEXT_DIST || ".next",
  ...(process.env.WARMSEAT_STATIC === "1" ? { output: "export" } : {}),
  reactStrictMode: true,
  // Local mode: proxy API calls to the local Python backend so the browser
  // sees a same-origin API (exactly like API Gateway would in AWS).
  ...(isLocal ? { async rewrites() {
    const backend = process.env.LOCAL_API_URL || "http://127.0.0.1:8088";
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backend}/api/v1/:path*`,
      },
    ];
  }} : {}),
};

export default nextConfig;
