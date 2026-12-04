import * as z from "zod/mini";

const nonNegativeNumber = z.number().check(z.nonnegative());

export const systemStatusArgsSchema = z.strictObject({});
export type SystemStatusArgs = z.infer<typeof systemStatusArgsSchema>;

export const systemStatusResultSchema = z.strictObject({
  hostname: z.string().check(z.minLength(1)),
  uptimeSec: nonNegativeNumber,
  loadAvg: z.tuple([nonNegativeNumber, nonNegativeNumber, nonNegativeNumber]),
  memory: z.strictObject({
    totalMB: nonNegativeNumber,
    availableMB: nonNegativeNumber,
  }),
  battery: z.nullable(
    z.strictObject({
      percent: z.number().check(z.gte(0), z.lte(100)),
      charging: z.boolean(),
    })
  ),
  time: z.string().check(z.minLength(1)),
});
export type SystemStatusResult = z.infer<typeof systemStatusResultSchema>;
