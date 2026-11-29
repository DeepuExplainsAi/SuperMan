// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
"use client";

/** Account menu that opens above the sidebar's user row. */
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import {
  BookIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  ExternalArrowIcon,
  HelpIcon,
  HomeIcon,
  SettingsIcon,
  SignOutIcon,
  SparkleSingleIcon,
  UserIcon,
  type IconComponent,
} from "@/components/ui/icons";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { useUI } from "@/lib/ui-store";
import type { ShellAccount } from "./account";
import { Avatar } from "./avatar";

/** Profile menu row: 36 px tall, 8 px radius, a 20 px icon box, 14/20 text. */
const ROW = "h-[36px] min-h-0 gap-[4px] rounded-[8px] px-[8px] py-0 text-[14px] font-normal leading-[20px] data-[highlighted]:bg-[var(--om-fill-subtle)]";
const DIVIDER = "mx-[8px] my-[4px] bg-[var(--om-border)]";

function RowIcon({ icon: Icon }: { icon: IconComponent }) {
  return (
    <span className="flex size-[20px] shrink-0 items-center justify-center">
      <Icon size={16} strokeWidth={2} />
    </span>
  );
}

const EXTERNAL_LINKS: readonly { label: string; href: string; icon: IconComponent }[] = [
  { label: "Homepage", href: "/?index=1", icon: HomeIcon },
  { label: "Get help", href: "/docs/getting-started", icon: HelpIcon },
  { label: "Docs", href: "/docs", icon: BookIcon },
];

export function UserMenu({ account, children }: { account: ShellAccount; children: ReactNode }) {
  const open = useUI((s) => s.open);

  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent side="top" align="start" sideOffset={4} className="w-[284px] min-w-[110px] p-[4px]">
        <div className="flex w-full items-center gap-[8px] rounded-[8px] px-[8px] py-[8px]">
          <div className="flex min-w-0 flex-1 items-center gap-[8px]">
            <Avatar src={account.avatarUrl} size={28} className="border border-[var(--om-border)]" />
            <div className="flex min-w-0 flex-1 flex-col justify-center">
              <span className="truncate text-[14px] font-medium leading-[20px] text-[var(--om-text-1)]">{account.name}</span>
              <span className="truncate text-[12px] leading-[16px] text-[var(--om-text-3)]">{account.workspace}</span>
            </div>
          </div>
          <ChevronsUpDownIcon size={16} className="shrink-0 text-[var(--om-icon-3)]" />
        </div>

        <MenuItem onSelect={() => open("settings", { tab: "billing" })} className={ROW}>
          <RowIcon icon={UserIcon} />
          <span className="min-w-0 flex-1 truncate px-[4px]">AI models</span>
        </MenuItem>
        <MenuItem onSelect={() => open("settings")} className={ROW}>
          <RowIcon icon={SettingsIcon} />
          <span className="min-w-0 flex-1 truncate px-[4px]">Settings</span>
        </MenuItem>

        <MenuSeparator className={DIVIDER} />

        {EXTERNAL_LINKS.map(({ label, href, icon }) => (
          <MenuItem key={label} asChild className={ROW}>
            <a href={href} target="_blank" rel="noreferrer">
              <RowIcon icon={icon} />
              <span className="min-w-0 flex-1 truncate px-[4px]">{label}</span>
              <ExternalArrowIcon size={16} className="text-[var(--om-icon-3)]" />
            </a>
          </MenuItem>
        ))}

        <MenuSeparator className={DIVIDER} />

        <MenuItem onSelect={() => void account.signOut()} className={cn(ROW, "text-[var(--om-danger)]")}>
          <RowIcon icon={SignOutIcon} />
          <span className="min-w-0 flex-1 truncate px-[4px]">Sign out</span>
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
