import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["tesseract.js", "unpdf", "@napi-rs/canvas"],
};

export default nextConfig;
