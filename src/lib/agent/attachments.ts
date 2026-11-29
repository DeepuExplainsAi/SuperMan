// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * The request shape of attachments on a new task (shared by the task, website and generator routes): a link, or a
 * file already uploaded to the user's computer through `POST /api/tasks/uploads`.
 */
import { z } from "zod";
import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isLocalMode, uploadsDir } from "@/lib/local/paths";

const REMOTE_UPLOAD_PATH = /^(\/root\/uploads\/[a-f0-9]{24})\/[^/\u0000-\u001f\\]{1,180}$/;
const NAME = /^[^/\\\u0000-\u001f]{1,180}$/;

/**
 * The `<uploads>/<24 hex>` folder an uploaded file lives in, or null when `path` is not an upload.
 * Local mode: an absolute path inside `uploadsDir()` (any OS, no `..`, no symlink escape). Remote: `/root/uploads/...`.
 */
export function uploadFolderOf(path: string): string | null {
  if (!isLocalMode()) return REMOTE_UPLOAD_PATH.exec(path)?.[1] ?? null;
  if (!isAbsolute(path) || path.includes("\u0000")) return null;
  const root = uploadsDir();
  const parts = relative(root, resolve(path)).split(sep);
  if (parts.length !== 2 || !/^[a-f0-9]{24}$/.test(parts[0]) || !NAME.test(parts[1]) || parts[1] === "..") return null;
  try {
    const real = realpathSync(path);
    if (relative(realpathSync(root), real).split(sep).includes("..") || isAbsolute(relative(realpathSync(root), real))) return null;
  } catch {
    // not on disk yet: the lexical check above is all there is
  }
  return join(root, parts[0]);
}

export const isUploadPath = (path: string): boolean => uploadFolderOf(path) !== null;

export const attachmentSchema = z
  .object({
    name: z.string().trim().min(1).max(500),
    url: z.string().max(4000).optional(),
    path: z.string().refine(isUploadPath, "not an uploaded file").optional(),
    size: z.number().int().nonnegative().max(200 * 1024 * 1024).optional(),
    mime: z.string().max(200).optional(),
    preview: z.string().max(2000).optional(),
  })
  .refine((a) => !!a.url || !!a.path, "an attachment needs a url or an uploaded path");

export const attachmentsSchema = z.array(attachmentSchema).max(50);
