// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/** Frame for the pages served beside the app (docs, download, legal): a plain header and footer, no account or sign-in. */
import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "@/config/brand";
import { libreBaskerville } from "./fonts";

const LINKS = [
  { label: "Docs", href: "/docs" },
  { label: "Download", href: "/download" },
  { label: "Privacy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
];

export function MarketingShell({ children }: { variant?: string; children: ReactNode }) {
  return (
    <div
      data-marketing-root=""
      className={`${libreBaskerville.variable} flex w-full flex-1 flex-col bg-[var(--om-bg)] font-sans text-[var(--om-text-1)] antialiased`}
    >
      <header className="flex h-16 w-full shrink-0 items-center justify-between px-6">
        <Link href="/app" className="font-serif text-[20px]">{brand.name}</Link>
        <nav className="flex gap-5 text-[14px]">
          {LINKS.slice(0, 2).map((l) => <Link key={l.href} href={l.href}>{l.label}</Link>)}
          <Link href="/app" className="font-medium">Open app</Link>
        </nav>
      </header>
      <div className="flex min-h-dvh w-full flex-col">{children}</div>
      <footer className="flex w-full shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--om-border)] px-6 py-6 text-[14px] text-[var(--om-text-3)]">
        <span>{brand.name} is open source and runs on your computer.</span>
        <nav className="flex gap-5">{LINKS.map((l) => <Link key={l.href} href={l.href}>{l.label}</Link>)}</nav>
      </footer>
    </div>
  );
}
