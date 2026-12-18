import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["lucide-react"],
  outputFileTracingRoot: path.join(__dirname),
  // The recorded sign takes are read at run time, so a hosted build must ship the folder.
  outputFileTracingIncludes: { "/api/signs": ["./data/signs/**/*.json"] },
};

export default nextConfig;
