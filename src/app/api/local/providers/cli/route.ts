import { requireSession } from "@/lib/session";
import { readLocalModelConfig } from "@/lib/db/local-models";
import { loadModelConfig } from "@/lib/local/agent-server";
import { isLocalMode } from "@/lib/local/paths";
import { readJsonLimited } from "@/lib/net/body";
import { CLI_IDS, detectCli, installCli, installJob, loginLine, type CliId } from "@/lib/local/providers/cli";
import { z } from "zod";

const idSchema = z.enum(CLI_IDS as [CliId, ...CliId[]]);

/** Detection for every subscription CLI: Not installed / Installed, not logged in / Ready. */
export async function GET() {
  await requireSession();
  if (!isLocalMode()) return Response.json({ error: "Local mode only" }, { status: 404 });
  const saved = (await readLocalModelConfig()) ?? loadModelConfig();
  const statuses = await Promise.all(CLI_IDS.map((id) => detectCli(id, saved.provider === id ? saved.cli : undefined)));
  return Response.json({ providers: statuses, jobs: Object.fromEntries(CLI_IDS.map((id) => [id, installJob(id)])) });
}

/** `install` downloads the CLI into the app folder (explicit click only); `login` returns the terminal line to run. */
export async function POST(request: Request) {
  await requireSession();
  if (!isLocalMode()) return Response.json({ error: "Local mode only" }, { status: 404 });
  try {
    const { id, action } = z.object({ id: idSchema, action: z.enum(["install", "login"]) }).parse(await readJsonLimited(request, 2048));
    if (action === "install") return Response.json({ job: installCli(id) }, { status: 202 });
    const line = loginLine(id);
    if (!line) return Response.json({ error: "Install the CLI first." }, { status: 409 });
    return Response.json({ line });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Invalid request" }, { status: 400 }); }
}
