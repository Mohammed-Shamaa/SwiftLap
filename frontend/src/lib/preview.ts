import { z } from "zod";

export const MAX_SOURCE_BYTES = 16_384;
export const MAX_PROJECT_PREVIEW_BYTES = 524_288;
export const MAX_PROJECT_PREVIEW_FILES = 256;

const signed = z.number().int().min(-1_000_000).max(1_000_000);
const length = z.number().int().min(0).max(400);
const color = z.enum(["blue", "indigo", "orange", "red", "green", "gray", "white", "black"]);
const style = z.strictObject({
  padding: length.optional(),
  font: z.enum(["body", "title", "title2", "title3", "headline", "caption", "largeTitle"]).optional(),
  fontSize: z.number().int().min(1).max(400).optional(),
  bold: z.boolean().optional(),
  foregroundColor: color.optional(),
  background: color.optional(),
  cornerRadius: length.optional(),
});

const stateKey = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/)
  .refine((name) => !["__proto__", "constructor", "prototype"].includes(name));

const textPart = z.union([
  z.strictObject({ literal: z.string() }),
  z.strictObject({ state: stateKey }),
]);

interface Stack {
  type: "VStack" | "HStack" | "ZStack" | "ScrollView";
  spacing: number;
  style: z.infer<typeof style>;
  children: ViewNode[];
}

const text = z.strictObject({ type: z.literal("Text"), parts: z.array(textPart), style });
const button = z.strictObject({
  type: z.literal("Button"), title: z.string(), style,
  increment: signed.optional(),
});
const control = z.strictObject({ type: z.enum(["TextField", "Toggle"]), title: z.string(), binding: stateKey, style });
const decoration = z.strictObject({ type: z.enum(["Spacer", "Divider"]), style });

export type ViewNode = Stack | z.infer<typeof text> | z.infer<typeof button> |
  z.infer<typeof control> | z.infer<typeof decoration>;

const view: z.ZodType<ViewNode> = z.lazy(() => z.union([
  z.strictObject({
    type: z.enum(["VStack", "HStack", "ZStack", "ScrollView"]), spacing: length, style, children: z.array(view).max(256),
  }),
  text,
  button,
  control,
  decoration,
]));

const diagnostic = z.strictObject({
  message: z.string(), line: z.number().int().positive(), column: z.number().int().positive(),
  path: z.string().optional(),
  suggestions: z.array(z.strictObject({
    message: z.string(),
    edits: z.array(z.strictObject({
      start: z.number().int().nonnegative(), end: z.number().int().nonnegative(), replacement: z.string(),
    })),
  })).optional(),
});

const response = z.strictObject({
  version: z.literal(1),
  root: view.optional(),
  initialCount: signed.optional(),
  initialState: z.record(stateKey, z.union([z.string(), z.boolean()])).optional(),
  diagnostics: z.array(diagnostic),
}).refine((value) => Boolean(value.root) === (value.diagnostics.length === 0));

export type Preview = z.infer<typeof response>;
export type Diagnostic = z.infer<typeof diagnostic>;

export function parseResponse(data: unknown): Preview {
  return response.parse(data);
}
