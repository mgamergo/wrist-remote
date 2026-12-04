import * as z from "zod/mini";
import {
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
    protocolVersion: 2,
    requestEnvelope: z.toJSONSchema(rpcRequestEnvelopeSchema),
    successEnvelope: z.toJSONSchema(rpcSuccessEnvelopeSchema),
    errorEnvelope: z.toJSONSchema(rpcErrorEnvelopeSchema),
    operations,
  };
}

if (import.meta.main) {
  console.log(JSON.stringify(createJsonSchemaDocument(), null, 2));
}
