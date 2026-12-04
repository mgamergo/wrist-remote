import { BasePage } from "@zeppos/zml/base-page";
import { px } from "@zos/utils";
import { button, go, title } from "../ui";

Page(
  BasePage({
    build(): void {
      title("PC Remote");
      button(px(110), "Status", () => go("page/status"));
      button(px(200), "Lock screen", () => go("page/lock"));
      button(px(290), "T3 threads", () => go("page/threads"));
    },
  })
);
