import type { RpcRequestEnvelope } from "@zpr/contract";

export interface Transport {
  send(request: RpcRequestEnvelope): Promise<unknown>;
}
