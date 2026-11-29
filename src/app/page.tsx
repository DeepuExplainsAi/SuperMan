// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
import { redirect } from "next/navigation";

/** The desktop app has no marketing landing page: the root opens the workspace. */
export default function RootPage() {
  redirect("/app");
}
