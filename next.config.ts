import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["tesseract.js", "unpdf", "@napi-rs/canvas"],
};

export default nextConfig;
