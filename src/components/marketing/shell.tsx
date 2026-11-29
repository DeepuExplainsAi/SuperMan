// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/** Frame for the local site pages (download, docs, legal): a plain header and footer, no accounts or pricing. */
import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "@/config/brand";
import { libreBaskerville } from "./fonts";
import { BrandMark } from "./brand-logo";

export type HeaderVariant = "site" | "landing";

const links = [
  { label: "Download", href: "/download" },
  { label: "Docs", href: "/docs" },
  { label: "Privacy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
];

export function MarketingShell({ children }: { variant?: HeaderVariant; children: ReactNode }) {
  return (
    <div data-marketing-root="" className={`${libreBaskerville.variable} flex w-full flex-1 flex-col bg-[var(--om-bg)] font-sans text-[var(--om-text-1)] antialiased`}>
      <header className="flex w-full items-center justify-between gap-4 border-b border-[var(--om-border)] px-6 py-4">
        <Link href="/" className="flex items-center gap-2 font-medium"><BrandMark width={28} height={28} />{brand.name}</Link>
        <nav className="flex items-center gap-5 text-sm">
          {links.map((l) => <Link key={l.href} href={l.href}>{l.label}</Link>)}
          <Link href="/app" className="rounded-lg border border-[var(--om-border)] px-3 py-1.5">Open workspace</Link>
        </nav>
      </header>
      <div className="flex min-h-[70dvh] w-full flex-1 flex-col">{children}</div>
      <footer className="border-t border-[var(--om-border)] px-6 py-6 text-sm">
        {brand.name} runs on your computer. Your tasks, files and settings stay on this device.
      </footer>
    </div>
  );
}
