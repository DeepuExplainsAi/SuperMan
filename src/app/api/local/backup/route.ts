import { connection } from "next/server";
import { requireSession } from "@/lib/session";
import { isLocalMode } from "@/lib/local/paths";
import { createBackup, stageRestore } from "@/lib/local/backup";
import { readLimited } from "@/lib/net/body";

const MAX = 1024 * 1024 * 1024;
const fail = (error: unknown, status = 400) => Response.json({ error: error instanceof Error ? error.message : "Request failed" }, { status });

/** Download a backup (database + secrets). The file contains the encryption keys: treat it like a password. */
export async function GET() {
  await connection();
  await requireSession();
  if (!isLocalMode()) return fail("Local mode only", 404);
  try {
    return new Response(await createBackup(), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="superman-backup-${new Date().toISOString().slice(0, 10)}.json"`, "Cache-Control": "no-store" } });
  } catch (error) { return fail(error, 500); }
}

/** Stage a backup; it replaces the current data the next time the application starts. */
export async function POST(request: Request) {
  await connection();
  await requireSession();
  if (!isLocalMode()) return fail("Local mode only", 404);
  try {
    stageRestore((await readLimited(request, MAX)).toString("utf8"));
    return Response.json({ staged: true, note: "Quit SuperMan completely and start it again to finish the restore. Your current data is kept in a .before-restore folder." });
  } catch (error) { return fail(error); }
}
