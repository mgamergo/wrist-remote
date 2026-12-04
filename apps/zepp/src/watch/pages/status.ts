import { BasePage } from "@zeppos/zml/base-page";
import { px } from "@zos/utils";
import type { ZmlRequester } from "../../transport/zml-transport";
import { formatStatus } from "../lib/status-view";
import type { WidgetHandle } from "../ui";
import { button, COLORS, rpc, setText, text, title } from "../ui";

let page: ZmlRequester | null = null;
let body: WidgetHandle | null = null;

function refresh(): void {
  if (!page || !body) return;
  setText(body, "Loading…", COLORS.text);
  void rpc(page, "system.status", {}).then((out) => {
    if (!body) return;
    if (!out.ok) {
      setText(body, out.error.message, COLORS.err);
      return;
    }
    setText(body, formatStatus(out.result), COLORS.text);
  });
}

Page(
  BasePage({
    build(): void {
      page = this;
      title("Status");
      body = text(0, px(105), px(480), "Loading…", { height: px(250) });
      refresh();
      button(px(390), "Refresh", () => refresh());
    },
    onDestroy(): void {
      page = null;
      body = null;
    },
  })
);
