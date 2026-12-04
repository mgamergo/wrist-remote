import { BasePage } from "@zeppos/zml/base-page";
import { align, text_style } from "@zos/ui";
import { truncate } from "@zpr/client-core/format";
import type { T3ThreadSummary } from "@zpr/contract/operations/t3-list-threads";
import { DOT_SIZE, dotAsset } from "../lib/asset-catalog";
import { PALETTE } from "../lib/palette";
import { threadSubtitle, threadTone, typeRanges } from "../lib/thread-visual";
import { clock, go, rpc } from "../ui/chrome";
import { guarded, showFault } from "../ui/fault";
import { screen } from "../ui/screen";
import type { WidgetHandle } from "../ui/widgets";
import { createList, line, setText } from "../ui/widgets";

const CARD = 1;
const LIVE_CARD = 2;

let alive = false;
let message: WidgetHandle | null = null;
let stopClock: (() => void) | null = null;

function itemConfig(typeId: number, background: number): Record<string, unknown> {
  const { s } = screen;
  const height = s(86);
  return {
    type_id: typeId,
    item_bg_color: background,
    item_bg_radius: Math.round(height / 2),
    item_press_effect: true,
    item_height: height,
    text_view: [
      {
        x: s(60),
        y: s(12),
        w: s(300),
        h: s(36),
        key: "title",
        color: PALETTE.text,
        text_size: s(25),
        align_h: align.LEFT,
        align_v: align.CENTER_V,
        text_style: text_style.ELLIPSIS,
        action: true,
      },
      {
        x: s(60),
        y: s(48),
        w: s(300),
        h: s(26),
        key: "sub",
        color: PALETTE.grey,
        text_size: s(18),
        align_h: align.LEFT,
        align_v: align.CENTER_V,
        text_style: text_style.ELLIPSIS,
        action: true,
      },
    ],
    text_view_count: 2,
    image_view: [{ x: s(28), y: s(35), w: s(DOT_SIZE), h: s(DOT_SIZE), key: "dot", action: true }],
    image_view_count: 1,
  };
}

function showThreads(threads: T3ThreadSummary[]): void {
  const now = Date.now();
  const rows = threads.map((thread) => ({
    title: truncate(thread.title, 40),
    sub: threadSubtitle(thread.status, thread.updatedAt, now),
    dot: dotAsset(threadTone(thread.status)),
  }));
  const types = threads.map((thread) => (threadTone(thread.status) === "live" ? LIVE_CARD : CARD));
  const ranges = typeRanges(types);
  const top = screen.y(112);
  createList({
    x: screen.x(46),
    y: top,
    w: screen.s(388),
    h: screen.height - top,
    item_space: screen.s(12),
    item_config: [itemConfig(CARD, PALETTE.card), itemConfig(LIVE_CARD, PALETTE.liveCard)],
    item_config_count: 2,
    data_array: rows,
    data_count: rows.length,
    data_type_config: ranges,
    data_type_config_count: ranges.length,
    item_click_func: (_list: unknown, index: number) => {
      const thread = threads[index];
      if (thread) go("page/thread", JSON.stringify({ id: thread.id, title: thread.title }));
    },
  });
}

Page(
  BasePage({
    build(): void {
      guarded("threads page", () => {
        alive = true;
        stopClock = clock(22, 22);
        line(56, "Threads", 30);
        message = line(200, "Loading…", 24, PALETTE.grey);
        rpc(this, "t3.listThreads", {})
          .then((out) => {
            if (!alive || !message) return;
            if (!out.ok) {
              setText(message, out.error.message, PALETTE.red);
              return;
            }
            if (out.result.threads.length === 0) {
              setText(message, "No threads yet");
              return;
            }
            setText(message, "");
            showThreads(out.result.threads);
          })
          .catch((error: unknown) => showFault("t3.listThreads", error));
      });
    },

    onDestroy(): void {
      alive = false;
      if (stopClock) stopClock();
      message = null;
    },
  })
);
