import type { Metadata, Viewport } from "next";
import "./globals.css";
import RouteGuard from "@/components/RouteGuard";
import Providers from "@/components/Providers";

export const metadata: Metadata = {
  title: "BebOne | Beb Wine Operations Platform",
  description: "Integrated operations platform for Beb Wine Company Limited - production, Farmer Supply, QA, inventory, sales, and administration.",
  manifest: "/manifest.json",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#b86a1b" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50"><Providers><RouteGuard />{children}</Providers></body>
    </html>
  );
}
