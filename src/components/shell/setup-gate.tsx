// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
"use client";

import type { ReactNode } from "react";

/**
 * Local-first: this computer is the agent computer, so there is no first-run provisioning step.
 * Kept as the layout's single wrapper so a future onboarding screen has one place to live.
 */
export function SetupGate({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
