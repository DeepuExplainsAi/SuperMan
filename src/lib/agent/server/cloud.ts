// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * One cloud computer in depth, for its detail page: details, rename, live readings, backups and restore,
 * resize within the catalog, SSH. Everything acts as the signed-in user with their Orgo key, inside their
 * workspace, and never changes the computer that runs the agent. Server only.
 */
import { isLocalMode } from "@/lib/local/paths";
import { freemem, totalmem, cpus, loadavg } from "node:os";
import { statfsSync } from "node:fs";
import { workspaceDir } from "@/lib/local/paths";
import { ComputerRequestError, listComputers, type ComputerScope } from "@/lib/orgo/computers";
import { COMPUTER_SIZES, describeSize } from "@/lib/orgo/plans";
import type { CloudComputer } from "@/lib/orgo/types";
import type { OrgoComputer } from "@/lib/orgo/user-client";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const enc = encodeURIComponent;

export const PROTECTED_REASON = "This computer runs the agent and can't be changed from here.";

/* ---------- guards ---------- */

/** The computer as the list shows it. 404 for anything outside the user's workspace. */
export async function findComputer(scope: ComputerScope, id: string): Promise<CloudComputer> {
  if (!UUID.test(id) && !(isLocalMode() && id === "local-host")) throw new ComputerRequestError("No such computer.", 404);
  const computer = (await listComputers(scope)).find((c) => c.id.toLowerCase() === id.toLowerCase());
  if (!computer) throw new ComputerRequestError("No such computer.", 404);
  return computer;
}

/** Same, and refuses the agent's own computer. */
export async function findChangeable(scope: ComputerScope, id: string): Promise<CloudComputer> {
  const computer = await findComputer(scope, id);
  if (computer.protected) throw new ComputerRequestError(PROTECTED_REASON, 403);
  return computer;
}

/* ---------- rename ---------- */

export async function renameComputer(scope: ComputerScope, id: string, name: string): Promise<CloudComputer> {
  const computer = await findChangeable(scope, id);
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new ComputerRequestError("Give the computer a name.", 400);
  if (clean.length > 80) throw new ComputerRequestError("Names are up to 80 characters.", 400);
  await scope.client.request<OrgoComputer>("PATCH", `/computers/${enc(computer.id)}`, { name: clean });
  return { ...(await findComputer(scope, id)), name: clean };
}

/* ---------- metrics ---------- */

export interface ComputerMetrics {
  /** Null when Orgo has no reading right now (stopped, or the host did not answer). */
  at: string;
  cpuPct: number | null;
  memUsedBytes: number | null;
  memTotalBytes: number | null;
  diskUsedBytes: number | null;
  diskTotalBytes: number | null;
  vcpus: number | null;
  /** 0 to 3: instance, desktop API and screen each healthy. */
  health: number | null;
}

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/** One point-in-time reading from Orgo (`GET /api/obs/{id}`); Orgo keeps no history, so the page keeps its own. */
export async function readMetrics(scope: ComputerScope, id: string): Promise<ComputerMetrics> {
  const computer = await findComputer(scope, id);
  if (isLocalMode()) { const disk = statfsSync(workspaceDir()); return { at: new Date().toISOString(), cpuPct: Math.min(100, loadavg()[0] / cpus().length * 100), memUsedBytes: totalmem() - freemem(), memTotalBytes: totalmem(), diskUsedBytes: (disk.blocks - disk.bfree) * disk.bsize, diskTotalBytes: disk.blocks * disk.bsize, vcpus: cpus().length, health: 3 }; }
  const answer = await scope.client.request<{ resources?: Record<string, unknown> | null }>("GET", `/obs/${enc(computer.id)}`, undefined, { timeoutMs: 10_000 });
  const r = answer?.resources ?? {};
  return {
    at: new Date().toISOString(),
    cpuPct: n(r.cpuPct),
    memUsedBytes: n(r.memUsedBytes),
    memTotalBytes: n(r.memTotalBytes),
    diskUsedBytes: n(r.diskUsedBytes),
    diskTotalBytes: n(r.diskTotalBytes),
    vcpus: n(r.vcpus),
    health: n(r.healthScore),
  };
}
