import { BasePage } from "@zeppos/zml/base-page";
import type { ZmlRequester } from "../../transport/zml-transport";
import { ease, sweepAngles } from "../lib/motion-math";
import { PALETTE } from "../lib/palette";
import type { StatusSummary } from "../lib/status-view";
import { summarizeStatus } from "../lib/status-view";
import { rpc } from "../ui/chrome";
import { guarded, showFault } from "../ui/fault";
import { ticker } from "../ui/motion";
import type { ArcHandle, WidgetHandle } from "../ui/widgets";
import { arc, line, onTap, setText, setVisible } from "../ui/widgets";

type Ring = { track: ArcHandle; fill: ArcHandle; duration: number };

let page: ZmlRequester | null = null;
let rings: Ring[] = [];
let hostname: WidgetHandle | null = null;
let uptime: WidgetHandle | null = null;
let legend: WidgetHandle[] = [];

function ring(radius: number, color: number, duration: number): Ring {
  const track = arc(240, 240, radius, 18, PALETTE.track, 0, 359.5);
  const fill = arc(240, 240, radius, 18, color, 270, 270);
  setVisible(fill.widget, false);
  return { track, fill, duration };
}

/** Rings sweep in from 12 o'clock with an ease-out curve when fresh data arrives. */
function sweep(fractions: Array<number | null>): void {
  const started = Date.now();
  rings.forEach((r, i) => {
    setVisible(r.fill.widget, (fractions[i] ?? 0) > 0);
  });
  ticker.add((now) => {
    let running = false;
    rings.forEach((r, i) => {
      const target = fractions[i] ?? 0;
      if (target <= 0) return;
      const t = (now - started) / r.duration;
      if (t < 1) running = true;
      const angles = sweepAngles(target * ease("easeout", t));
      r.fill.setAngles(angles.start, angles.end);
    });
    return running;
  });
}

function show(summary: StatusSummary): void {
  if (hostname) setText(hostname, summary.hostname, PALETTE.text);
  if (uptime) setText(uptime, summary.uptime, PALETTE.grey);
  const [battery, memory, load] = legend;
  if (battery)
    setText(battery, summary.batteryText, summary.battery === null ? PALETTE.grey : PALETTE.accent);
  if (memory) setText(memory, summary.memoryText);
  if (load) setText(load, summary.loadText);
  sweep([summary.battery, summary.memory, summary.load]);
}

function refresh(): void {
  if (!page) return;
  if (hostname) setText(hostname, "…", PALETTE.grey);
  rpc(page, "system.status", {})
    .then((out) => {
      if (!page) return;
      if (!out.ok) {
        if (hostname) setText(hostname, "Offline", PALETTE.red);
        if (uptime) setText(uptime, out.error.message, PALETTE.grey);
        return;
      }
      show(summarizeStatus(out.result));
    })
    .catch((error: unknown) => showFault("system.status", error));
}

Page(
  BasePage({
    build(): void {
      guarded("status page", () => {
        page = this;
        rings = [
          ring(206, PALETTE.accent, 1200),
          ring(178, PALETTE.memory, 1400),
          ring(150, PALETTE.load, 1600),
        ];
        hostname = line(166, "…", 38);
        uptime = line(216, "", 20, PALETTE.grey);
        legend = [
          line(258, "", 18, PALETTE.accent),
          line(286, "", 18, PALETTE.memory),
          line(314, "", 18, PALETTE.load),
        ];
        onTap(hostname, refresh);
        refresh();
      });
    },

    onDestroy(): void {
      ticker.clear();
      page = null;
      rings = [];
      hostname = null;
      uptime = null;
      legend = [];
    },
  })
);
