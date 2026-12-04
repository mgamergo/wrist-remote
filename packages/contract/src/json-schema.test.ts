import { describe, expect, test } from "bun:test";
import { createJsonSchemaDocument } from "./json-schema";
import { OPERATION_NAMES } from "./registry";

type SchemaDocument = {
  protocolVersion: number;
  requestEnvelope: { additionalProperties?: unknown };
  operations: Record<string, { args: { additionalProperties?: unknown } }>;
};

describe("JSON Schema emitter", () => {
  test("emits a document for every operation", () => {
    const document = JSON.parse(JSON.stringify(createJsonSchemaDocument())) as SchemaDocument;

    expect(document.protocolVersion).toBe(2);
    expect(Object.keys(document.operations).sort()).toEqual([...OPERATION_NAMES].sort());
    expect(document.requestEnvelope.additionalProperties).toBe(false);
  });

  test("marks strict operation objects as closed", () => {
    const document = JSON.parse(JSON.stringify(createJsonSchemaDocument())) as SchemaDocument;

    for (const operation of Object.values(document.operations)) {
      expect(operation.args.additionalProperties).toBe(false);
    }
  });
});
