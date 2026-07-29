import type { Metadata } from "next";
import { Fraunces, Manrope } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const display = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const body = Manrope({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Resume Parser",
  description: "Parse resumes locally with Ollama, confirm details, enrich from LinkedIn, GitHub, and portfolios.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="border-b border-[var(--line)]/70 bg-white/40 px-5 py-4 backdrop-blur-sm sm:px-8">
          <div className="mx-auto flex max-w-6xl items-center justify-between">
            <Link href="/" className="group flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-sm font-bold text-white">
                R
              </span>
              <span className="font-display text-lg tracking-tight text-[var(--ink)] group-hover:text-[var(--accent-ink)]">
                Resume Parser
              </span>
            </Link>
            <p className="hidden text-xs font-medium tracking-wide text-[var(--muted)] sm:block">
              Parse · Verify · Enrich
            </p>
          </div>
        </header>
        <main className="flex-1 px-5 pb-16 pt-6 sm:px-8">{children}</main>
      </body>
    </html>
  );
}
