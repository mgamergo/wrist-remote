import { BasePage } from "@zeppos/zml/base-page";
import { align, widget } from "@zos/ui";
import { px } from "@zos/utils";
import { truncate } from "@zpr/client-core/format";
import type { T3ThreadSummary } from "@zpr/contract/operations/t3-list-threads";
import type { ZmlRequester } from "../../transport/zml-transport";
import type { WidgetHandle } from "../ui";
import { COLORS, createUiWidget, go, rpc, setText, text, title } from "../ui";

let page: ZmlRequester | null = null;
let body: WidgetHandle | null = null;

function showThreads(threads: T3ThreadSummary[]): void {
  const rows = threads.map((thread) => ({ name: truncate(thread.title, 24) }));
  createUiWidget(widget.SCROLL_LIST, {
    x: px(30),
    y: px(100),
    w: px(420),
    h: px(360),
    item_space: px(10),
    item_config: [
      {
        type_id: 1,
        item_bg_color: COLORS.button,
        item_bg_radius: px(24),
        item_press_effect: true,
        text_view: [
          {
            x: px(20),
            y: 0,
            w: px(380),
            h: px(72),
            key: "name",
            color: COLORS.text,
            text_size: px(24),
            align_h: align.LEFT,
            align_v: align.CENTER_V,
            action: true,
          },
        ],
        text_view_count: 1,
        image_view: [],
        image_view_count: 0,
        item_height: px(72),
      },
    ],
    item_config_count: 1,
    data_array: rows,
    data_count: rows.length,
    data_type_config: [{ start: 0, end: rows.length - 1, type_id: 1 }],
    data_type_config_count: 1,
    item_click_func: (_event: unknown, index: number) => {
      const thread = threads[index];
      if (thread) go("page/thread", JSON.stringify({ id: thread.id, title: thread.title }));
    },
  });
}

function load(): void {
  if (!page) return;
  void rpc(page, "t3.listThreads", {}).then((out) => {
    if (!body) return;
    if (!out.ok) {
      setText(body, out.error.message, COLORS.err);
      return;
    }
    const threads = out.result.threads;
    if (threads.length === 0) {
      setText(body, "No threads", COLORS.text);
      return;
    }
    setText(body, "", COLORS.text);
    showThreads(threads);
  });
}

Page(
  BasePage({
    build(): void {
      page = this;
      title("T3 threads");
      body = text(0, px(110), px(480), "Loading…");
      load();
    },
    onDestroy(): void {
      page = null;
      body = null;
    },
  })
);
