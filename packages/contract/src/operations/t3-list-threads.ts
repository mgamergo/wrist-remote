import * as z from "zod/mini";

export const t3ListThreadsArgsSchema = z.strictObject({});
export type T3ListThreadsArgs = z.infer<typeof t3ListThreadsArgsSchema>;

export const t3ThreadSummarySchema = z.strictObject({
  id: z.string().check(z.minLength(1)),
  title: z.string().check(z.maxLength(60)),
  status: z.string().check(z.minLength(1)),
  updatedAt: z.nullable(z.string()),
});
export type T3ThreadSummary = z.infer<typeof t3ThreadSummarySchema>;

export const t3ListThreadsResultSchema = z.strictObject({
  threads: z.array(t3ThreadSummarySchema).check(z.maxLength(20)),
});
export type T3ListThreadsResult = z.infer<typeof t3ListThreadsResultSchema>;
