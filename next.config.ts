import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["lucide-react"],
  // The dev "N" badge sat on top of the header's main button.
  devIndicators: false,
  outputFileTracingRoot: path.join(__dirname),
  // The recorded sign takes are read at run time, so a hosted build must ship the folder.
  outputFileTracingIncludes: { "/api/signs": ["./data/signs/**/*.json"] },
};

export default nextConfig;
