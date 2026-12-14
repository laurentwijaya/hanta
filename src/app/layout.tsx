import type { Metadata } from "next";
import { isDemoMode } from "@/lib/demoMode";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hanta — Personal Job Hunt Assistant",
  description: "Evidence-backed job matching and application tracking.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const demoMode = isDemoMode();
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500&family=Fira+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {demoMode && <div role="status" className="bg-muted px-4 py-2 text-center text-sm font-semibold">Demo data is active — all sample jobs and profile details are fictional.</div>}
        {children}
      </body>
    </html>
  );
}
