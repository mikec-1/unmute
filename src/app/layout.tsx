import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SignRelay — Autonomous Accessibility Call & Action Agent",
  description:
    "Steer live phone and voice calls with webcam hand signs and custom macros, powered by Grok tool calling and Mazed.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
