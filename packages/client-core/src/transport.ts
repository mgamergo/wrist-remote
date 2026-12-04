import type { RpcRequestEnvelope } from "@zpr/contract/envelope";

export interface Transport {
  send(request: RpcRequestEnvelope): Promise<unknown>;
}
