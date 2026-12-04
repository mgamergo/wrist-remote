import { BasePage } from "@zeppos/zml/base-page";
import { back } from "@zos/router";
import { px } from "@zos/utils";
import type { ZmlRequester } from "../../transport/zml-transport";
import type { WidgetHandle } from "../ui";
import { button, COLORS, rpc, setText, text, title } from "../ui";

let page: ZmlRequester | null = null;
let body: WidgetHandle | null = null;

function lock(): void {
  if (!page || !body) return;
  setText(body, "Locking…", COLORS.text);
  void rpc(page, "system.lockScreen", {}).then((out) => {
    if (!body) return;
    if (out.ok && out.result.locked === true) {
      setText(body, "Screen locked", COLORS.ok);
    } else {
      setText(body, out.ok ? "Not confirmed" : out.error.message, COLORS.err);
    }
  });
}

Page(
  BasePage({
    build(): void {
      page = this;
      title("Lock screen");
      body = text(0, px(110), px(480), "Lock the PC screen?", { height: px(80) });
      button(px(200), "Confirm lock", () => lock());
      button(px(290), "Cancel", () => back());
    },
    onDestroy(): void {
      page = null;
      body = null;
    },
  })
);
