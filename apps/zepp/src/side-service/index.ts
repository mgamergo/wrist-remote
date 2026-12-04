import { BaseSideService, settingsLib } from "@zeppos/zml/base-side";
import { createSideRpcHandler } from "./rpc-service";

type SideResponder = (error: unknown, data: unknown) => void;

const handleRpc = createSideRpcHandler({
  settings: settingsLib,
  fetchImpl: (request) => fetch(request),
  timeoutMs: 20_000,
});

AppSideService(
  BaseSideService({
    onInit(): void {},

    async onRequest(req: { method: string; params: unknown }, res: SideResponder): Promise<void> {
      if (req.method !== "RPC") {
        res(null, {
          ok: false,
          id: null,
          op: null,
          error: { code: "bad_response", message: "Bad response" },
        });
        return;
      }
      res(null, await handleRpc(req.params));
    },

    onRun(): void {},
    onDestroy(): void {},
  })
);
