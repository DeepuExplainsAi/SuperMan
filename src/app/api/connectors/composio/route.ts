// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { readJsonLimited } from "@/lib/net/body";
import { clearComposioKey, composioStatus, saveComposioKey } from "@/lib/connectors/composio";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Composio connector: the user's own project API key, sealed at rest.
 * GET reads the live status (toolkits + connected accounts); POST verifies then saves a key; DELETE forgets it.
 */
export async function GET() {
  const session = await requireSession();
  return Response.json(await composioStatus(session.userId), { headers: NO_STORE });
}

export async function POST(request: Request) {
  const session = await requireSession();
  try {
    const { apiKey } = z.object({ apiKey: z.string().trim().min(8).max(500) }).parse(await readJsonLimited(request, 4096));
    const status = await saveComposioKey(session.userId, apiKey);
    return Response.json(status, { headers: NO_STORE });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not save the Composio key." }, { status: 400, headers: NO_STORE });
  }
}

export async function DELETE() {
  const session = await requireSession();
  await clearComposioKey(session.userId);
  return Response.json({ configured: false, verified: false, toolkits: [], connections: [] }, { headers: NO_STORE });
}
