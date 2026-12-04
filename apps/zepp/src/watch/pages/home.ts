import { BasePage } from "@zeppos/zml/base-page";
import { PALETTE } from "../lib/palette";
import { summarizeStatus } from "../lib/status-view";
import { clock, go, rpc } from "../ui/chrome";
import { guarded, showFault } from "../ui/fault";
import { ticker } from "../ui/motion";
import type { Orb } from "../ui/orb";
import { createOrb } from "../ui/orb";
import type { WidgetHandle } from "../ui/widgets";
import { line, roundButton, setText, text } from "../ui/widgets";

let alive = false;
let hostname: WidgetHandle | null = null;
let statusLine: WidgetHandle | null = null;
let orb: Orb | null = null;
let stopClock: (() => void) | null = null;

Page(
  BasePage({
    build(): void {
      guarded("home page", () => {
        alive = true;
        stopClock = clock();
        orb = createOrb(240, 138, "md", false);
        hostname = line(198, "PC Remote", 40);
        statusLine = line(250, "connecting…", 21, PALETTE.grey);

        roundButton("threads", 132, 340, () => go("page/threads"));
        roundButton("status", 240, 340, () => go("page/status"));
        roundButton("lock", 348, 340, () => go("page/lock"));
        for (const [x, label] of [
          [132, "Threads"],
          [240, "Status"],
          [348, "Lock"],
        ] as const) {
          text(x - 60, 392, 120, 30, label, { size: 19, color: PALETTE.grey, wrap: false });
        }

        rpc(this, "system.status", {})
          .then((out) => {
            if (!alive || !hostname || !statusLine) return;
            if (!out.ok) {
              setText(statusLine, out.error.message, PALETTE.red);
              return;
            }
            const summary = summarizeStatus(out.result);
            setText(hostname, summary.hostname);
            setText(statusLine, summary.homeLine, PALETTE.grey);
          })
          .catch((error: unknown) => showFault("system.status", error));
      });
    },

    onDestroy(): void {
      alive = false;
      orb?.stop();
      ticker.clear();
      if (stopClock) stopClock();
      orb = null;
      hostname = null;
      statusLine = null;
    },
  })
);
