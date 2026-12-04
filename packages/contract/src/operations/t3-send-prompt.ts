import * as z from "zod/mini";

export const t3SendPromptArgsSchema = z.strictObject({
  threadId: z.string().check(z.minLength(1)),
  text: z.string().check(z.minLength(1), z.maxLength(2000)),
});
export type T3SendPromptArgs = z.infer<typeof t3SendPromptArgsSchema>;

export const t3SendPromptResultSchema = z.strictObject({
  threadId: z.string().check(z.minLength(1)),
  delivered: z.literal(true),
  messageId: z.string().check(z.minLength(1)),
});
export type T3SendPromptResult = z.infer<typeof t3SendPromptResultSchema>;
