import { push } from "@zos/router";
import { Time, VIBRATOR_SCENE_SHORT_STRONG, Vibrator } from "@zos/sensor";
import { getTimeFormat, TIME_FORMAT_12 } from "@zos/settings";
import type { RequestId } from "@zpr/contract/envelope";
import type { ArgsOf, OperationName } from "@zpr/contract/registry";
import type { ZmlRequester } from "../../transport/zml-transport";
import { createZmlTransport } from "../../transport/zml-transport";
import { PALETTE } from "../lib/palette";
import { formatClock } from "../lib/thread-visual";
import type { WatchRpcResult } from "../lib/watch-rpc";
import { callWatchRpc } from "../lib/watch-rpc";
import type { WidgetHandle } from "./widgets";
import { line, setText } from "./widgets";

export function rpc<Op extends OperationName>(
  page: ZmlRequester,
  op: Op,
  args: ArgsOf<Op>,
  requestId?: RequestId
): Promise<WatchRpcResult<Op>> {
  return callWatchRpc(createZmlTransport(page), op, args, requestId);
}

export function go(url: string, params?: string): void {
  push(params === undefined ? { url } : { url, params });
}

function clockText(): string {
  const time = new Time();
  let twelveHour = false;
  try {
    twelveHour = getTimeFormat() === TIME_FORMAT_12;
  } catch {
    // Older firmware without the setting reads as 24-hour.
  }
  return formatClock(time.getHours(), time.getMinutes(), twelveHour);
}

/** The small clock at the top of every screen; call the returned function on destroy. */
export function clock(y = 26, size = 28): () => void {
  const widget: WidgetHandle = line(y, clockText(), size, PALETTE.text);
  const timer = setInterval(() => setText(widget, clockText()), 15000);
  return () => clearInterval(timer);
}

export function buzz(): void {
  try {
    const vibrator = new Vibrator();
    vibrator.setMode({ mode: VIBRATOR_SCENE_SHORT_STRONG });
    vibrator.start();
  } catch {
    // Haptics are a nicety; the screen already shows the state.
  }
}
