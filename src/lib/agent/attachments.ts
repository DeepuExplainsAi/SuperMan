// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * The request shape of attachments on a new task (shared by the task, website and generator routes): a link, or a
 * file already uploaded to the user's computer through `POST /api/tasks/uploads`.
 */
import { z } from "zod";
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { uploadsDir } from "@/lib/local/paths";

/**
 * True when `p` is `<uploadsDir>/<24 hex id>/<file name>` on this machine (any OS). Rejects `..`, nested paths and
 * symlinks that resolve outside the uploads directory.
 */
export function isUploadPath(p: string): boolean {
  if (!p || p.includes("\u0000") || !isAbsolute(p)) return false;
  const root = resolve(uploadsDir());
  const rel = relative(root, resolve(p));
  const parts = rel.split(sep);
  if (parts.length !== 2 || !/^[a-f0-9]{24}$/.test(parts[0]) || !parts[1] || parts[1] === ".." || parts[1].length > 180) return false;
  if (/[\u0000-\u001f]/.test(parts[1])) return false;
  try {
    const real = relative(realpathSync(root), realpathSync(resolve(p)));
    return !real.startsWith("..") && !isAbsolute(real);
  } catch {
    return true; // not on disk yet: the lexical check above already holds
  }
}

export const attachmentSchema = z
  .object({
    name: z.string().trim().min(1).max(500),
    url: z.string().max(4000).optional(),
    path: z.string().max(4000).refine(isUploadPath, "not an uploaded file").optional(),
    size: z.number().int().nonnegative().max(200 * 1024 * 1024).optional(),
    mime: z.string().max(200).optional(),
    preview: z.string().max(2000).optional(),
  })
  .refine((a) => !!a.url || !!a.path, "an attachment needs a url or an uploaded path");

export const attachmentsSchema = z.array(attachmentSchema).max(50);
