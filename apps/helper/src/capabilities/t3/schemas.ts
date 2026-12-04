import * as z from "zod/mini";

const optionalString = z.optional(z.string());

export const t3CliThreadSchema = z.looseObject({
  threadId: optionalString,
  id: optionalString,
  title: optionalString,
  status: optionalString,
  updatedAt: optionalString,
});
export type T3CliThread = z.infer<typeof t3CliThreadSchema>;

export const t3CliThreadListSchema = z.array(t3CliThreadSchema);

export const t3CliMessageSchema = z.looseObject({
  role: optionalString,
  text: optionalString,
  at: z.optional(z.unknown()),
  createdAt: z.optional(z.unknown()),
  timestamp: z.optional(z.unknown()),
});
export type T3CliMessage = z.infer<typeof t3CliMessageSchema>;

export const t3CliShowSchema = z.looseObject({
  thread: z.looseObject({
    status: optionalString,
  }),
  messages: z.array(t3CliMessageSchema),
  error: z.optional(z.unknown()),
});
export type T3CliShow = z.infer<typeof t3CliShowSchema>;

export const t3CliDeliverySchema = z.enum(["started", "queued", "steered", "restarted"]);

export const t3CliSendReceiptSchema = z.looseObject({
  threadId: z.string().check(z.minLength(1)),
  messageId: z.string().check(z.minLength(1)),
  delivery: t3CliDeliverySchema,
});
export type T3CliSendReceipt = z.infer<typeof t3CliSendReceiptSchema>;
