import { z } from "zod";

export const MAX_SOURCE_BYTES = 16_384;
export const MAX_PROJECT_PREVIEW_BYTES = 524_288;
export const MAX_PROJECT_PREVIEW_FILES = 256;

const signed = z.number().int().min(-1_000_000).max(1_000_000);
const length = z.number().int().min(0).max(400);
const color = z.enum(["blue", "indigo", "orange", "red", "green", "gray", "white", "black"]);
const style = z.strictObject({
  padding: length.optional(),
  font: z.enum(["body", "title", "headline", "caption", "largeTitle"]).optional(),
  foregroundColor: color.optional(),
  background: color.optional(),
  cornerRadius: length.optional(),
});

const textPart = z.union([
  z.strictObject({ literal: z.string() }),
  z.strictObject({ state: z.literal("count") }),
]);

interface Stack {
  type: "VStack" | "HStack";
  spacing: number;
  style: z.infer<typeof style>;
  children: ViewNode[];
}

const text = z.strictObject({ type: z.literal("Text"), parts: z.array(textPart), style });
const button = z.strictObject({
  type: z.literal("Button"), title: z.string(), style,
  increment: signed.optional(),
});

export type ViewNode = Stack | z.infer<typeof text> | z.infer<typeof button>;

const view: z.ZodType<ViewNode> = z.lazy(() => z.union([
  z.strictObject({
    type: z.enum(["VStack", "HStack"]), spacing: length, style, children: z.array(view).max(256),
  }),
  text,
  button,
]));

const diagnostic = z.strictObject({
  message: z.string(), line: z.number().int().positive(), column: z.number().int().positive(),
  path: z.string().optional(),
});

const response = z.strictObject({
  version: z.literal(1),
  root: view.optional(),
  initialCount: signed.optional(),
  diagnostics: z.array(diagnostic),
}).refine((value) => Boolean(value.root) === (value.diagnostics.length === 0));

export type Preview = z.infer<typeof response>;
export type Diagnostic = z.infer<typeof diagnostic>;

export function parseResponse(data: unknown): Preview {
  return response.parse(data);
}
