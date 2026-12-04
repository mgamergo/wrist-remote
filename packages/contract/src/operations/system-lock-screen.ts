import * as z from "zod/mini";

export const systemLockScreenArgsSchema = z.strictObject({});
export type SystemLockScreenArgs = z.infer<typeof systemLockScreenArgsSchema>;

export const systemLockScreenResultSchema = z.strictObject({
  locked: z.literal(true),
});
export type SystemLockScreenResult = z.infer<typeof systemLockScreenResultSchema>;
