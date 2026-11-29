// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
import type { NextRequest } from "next/server";
import { json, withUser } from "@/lib/orgo/http";

/** GET /api/me: the person using this computer. There is no account, plan or credit balance. */
export function GET(req: NextRequest) {
  return withUser(req, async ({ session }) =>
    json({
      user: { id: session.userId, name: session.name, email: session.email, avatarUrl: session.avatarUrl ?? null, plan: "Local", dev: false },
      credits: { balanceCents: null },
      homeComputer: { id: "local-host", status: "running" },
    }),
  );
}
