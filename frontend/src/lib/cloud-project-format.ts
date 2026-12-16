import { z } from "zod";

export const maxCloudBytes = 3 * 1024 * 1024;
const path = z.string().min(1).max(512).refine((value) =>
  value.split("/").every((part) => part && part !== "." && part !== ".." && !/[\\:\u0000-\u001f]/.test(part)));

export const projectId = z.uuid();
export const cloudPayload = z.object({
  name: z.string().trim().min(1).max(255),
  entry: path.nullable(),
  revision: z.number().int().positive().nullable(),
  files: z.array(z.discriminatedUnion("type", [
    z.object({ path, type: z.literal("text"), data: z.string() }),
    z.object({ path, type: z.literal("binary"), data: z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/), mime: z.string().max(200) }),
  ])).max(3000),
}).refine(({ files, entry }) => {
  const paths = new Set(files.map((file) => file.path));
  return paths.size === files.length && (entry === null || paths.has(entry));
});
