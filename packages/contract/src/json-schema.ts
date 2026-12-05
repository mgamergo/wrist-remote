import * as z from "zod/mini";
import {
  PROTOCOL_VERSION,
  rpcErrorEnvelopeSchema,
  rpcRequestEnvelopeSchema,
  rpcSuccessEnvelopeSchema,
} from "./envelope";
import { OPERATIONS } from "./registry";

type OperationJsonSchemas = Record<string, { args: unknown; result: unknown }>;

export function createJsonSchemaDocument() {
  const operations: OperationJsonSchemas = {};
  for (const [name, operation] of Object.entries(OPERATIONS)) {
    operations[name] = {
      args: z.toJSONSchema(operation.argsSchema),
      result: z.toJSONSchema(operation.resultSchema),
    };
  }

  return {
    protocolVersion: PROTOCOL_VERSION,
    requestEnvelope: z.toJSONSchema(rpcRequestEnvelopeSchema),
    successEnvelope: z.toJSONSchema(rpcSuccessEnvelopeSchema),
    errorEnvelope: z.toJSONSchema(rpcErrorEnvelopeSchema),
    operations,
  };
}

/** Exact text of the committed `docs/protocol.schema.json`, for clients not written in TypeScript. */
export function renderJsonSchemaDocument(): string {
  return `${JSON.stringify(createJsonSchemaDocument(), null, 2)}\n`;
}

if (import.meta.main) {
  process.stdout.write(renderJsonSchemaDocument());
}
