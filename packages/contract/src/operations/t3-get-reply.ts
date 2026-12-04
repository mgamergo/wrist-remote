import * as z from "zod/mini";

export const t3GetReplyArgsSchema = z.strictObject({
  threadId: z.string().check(z.minLength(1)),
});
export type T3GetReplyArgs = z.infer<typeof t3GetReplyArgsSchema>;

export const t3GetReplyResultSchema = z.strictObject({
  threadId: z.string().check(z.minLength(1)),
  state: z.string().check(z.minLength(1)),
  reply: z.nullable(
    z.strictObject({
      text: z.string().check(z.maxLength(1500)),
    })
  ),
});
export type T3GetReplyResult = z.infer<typeof t3GetReplyResultSchema>;
