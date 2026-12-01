import { requireSession } from "@/lib/session";
import { readLocalModelConfig, writeLocalModelConfig } from "@/lib/db/local-models";
import { loadModelConfig, saveModelConfig, type ModelConfig } from "@/lib/local/agent-server";
import { isLocalMode } from "@/lib/local/paths";
import { readJsonLimited } from "@/lib/net/body";
import { CLI_IDS, isCliProvider } from "@/lib/local/providers/cli";
import { API_PROVIDERS, validateBase } from "@/lib/local/providers/endpoints";
import { checkSavedModel, getModels } from "@/lib/local/providers/models-live";
import { testModel } from "@/lib/local/providers/model-test";
import { z } from "zod";

const providerEnum = z.enum([...API_PROVIDERS, ...CLI_IDS, "none"]);
const cliSchema = z.object({
  command: z.string().max(1000).optional(),
  args: z.array(z.string().max(300)).max(40).optional(),
  format: z.enum(["text", "json-lines", "stream-json"]).optional(),
  permission: z.enum(["safe", "edits", "full"]).optional(),
  /** Antigravity CLI only; its own list from `agy --help`. */
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
  timeoutSec: z.number().int().min(10).max(24 * 3600).optional(),
}).optional();
const configSchema = z.object({
  provider: providerEnum,
  modeModels: z.object({ lite: z.string().max(200).optional(), standard: z.string().max(200).optional(), max: z.string().max(200).optional(), flex: z.string().max(200).optional() }).optional(),
  model: z.string().min(1).max(200), apiKey: z.string().max(1000).optional(),
  baseUrl: z.string().url().optional(),
  cli: cliSchema,
  /** "Save anyway" after a failed test call. */
  skipTest: z.boolean().optional(),
});
const local404 = () => Response.json({ error: "Local mode only" }, { status: 404 });
const fail = (error: unknown, status = 400) => Response.json({ error: error instanceof Error ? error.message : "Invalid request" }, { status });

export async function GET() {
  await requireSession();
  if (!isLocalMode()) return local404();
  const config = (await readLocalModelConfig()) ?? loadModelConfig();
  const { apiKey, ...publicConfig } = config;
  let savedCheck: ReturnType<typeof checkSavedModel> | undefined;
  if (config.provider !== "none" && config.model && config.model !== "local") {
    savedCheck = checkSavedModel(config.provider, config.model, await getModels({ provider: config.provider, baseUrl: config.baseUrl, apiKey, cli: config.cli }).catch(() => ({ provider: config.provider, models: [], fetchedAt: null, source: "fallback" as const })));
  }
  return Response.json({ ...publicConfig, hasApiKey: Boolean(apiKey), savedCheck });
}

export async function PUT(request: Request) {
  await requireSession();
  if (!isLocalMode()) return local404();
  try {
    const { skipTest, ...config } = configSchema.parse(await readJsonLimited(request, 16384));
    validateBase(config.baseUrl, config.provider);
    if (config.provider === "custom-cli" && !config.cli?.command) throw new Error("Choose the executable of your custom CLI.");
    const previous = (await readLocalModelConfig()) ?? loadModelConfig();
    if (isCliProvider(config.provider)) delete config.apiKey; // CLI logins stay inside the CLI
    else if (config.apiKey === undefined && config.provider === previous.provider) config.apiKey = previous.apiKey;
    if (config.provider !== "none" && !skipTest) {
      try { await testModel({ provider: config.provider, model: config.model, baseUrl: config.baseUrl, apiKey: config.apiKey, cli: config.cli }); }
      catch (e) { return Response.json({ error: `Test call failed: ${e instanceof Error ? e.message : e}`, canSkip: true }, { status: 422 }); }
    }
    await writeLocalModelConfig(config as ModelConfig);
    saveModelConfig(config as ModelConfig);
    return Response.json({ saved: true });
  } catch (error) { return fail(error); }
}

/** Live model list for a provider (cached; `refresh` forces a fetch). Never fails: errors come back beside the cached list. */
export async function POST(request: Request) {
  await requireSession();
  if (!isLocalMode()) return local404();
  try {
    const body = z.object({ provider: providerEnum, baseUrl: z.string().url().optional(), apiKey: z.string().max(1000).optional(), refresh: z.boolean().optional(), cli: cliSchema }).parse(await readJsonLimited(request, 16384));
    validateBase(body.baseUrl, body.provider);
    const saved = (await readLocalModelConfig()) ?? loadModelConfig();
    const apiKey = body.apiKey ?? (saved.provider === body.provider ? saved.apiKey : undefined);
    const list = await getModels({ provider: body.provider, baseUrl: body.baseUrl, apiKey, cli: body.cli ?? saved.cli, refresh: body.refresh });
    const check = saved.provider === body.provider && saved.model ? checkSavedModel(body.provider, saved.model, list) : undefined;
    return Response.json({ models: list.models.map((m) => m.id), entries: list.models, source: list.source, fetchedAt: list.fetchedAt, error: list.error, savedCheck: check });
  } catch (error) { return fail(error); }
}
