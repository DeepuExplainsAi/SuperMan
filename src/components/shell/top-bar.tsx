// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
"use client";

/** 48 px bar above the Home screen: mode picker on the left, nothing on the right. */
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { ModePicker } from "./mode-picker";

export function TopBar({ left, className }: { left?: ReactNode; className?: string }) {
  return (
    <header
      className={cn(
        "sticky top-0 z-10 flex h-[48px] w-full shrink-0 items-center justify-between border-b border-transparent bg-[var(--om-bg)] py-[8px] pe-[20px] ps-[16px] md:pe-[24px]",
        className,
      )}
    >
      <div className="relative z-20 flex min-w-0 items-center overflow-hidden">{left ?? <ModePicker />}</div>
    </header>
  );
}
