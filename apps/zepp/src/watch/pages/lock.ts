import { BasePage } from "@zeppos/zml/base-page";
import { event } from "@zos/ui";
import type { ZmlRequester } from "../../transport/zml-transport";
import { BUTTONS, buttonAsset } from "../lib/asset-catalog";
import type { HoldState } from "../lib/hold-to-confirm";
import { holdProgress, stepHold } from "../lib/hold-to-confirm";
import { sweepAngles } from "../lib/motion-math";
import { PALETTE } from "../lib/palette";
import { buzz, rpc } from "../ui/chrome";
import { guarded, showFault } from "../ui/fault";
import { ticker } from "../ui/motion";
import type { ArcHandle, WidgetHandle } from "../ui/widgets";
import { arc, image, line, setSrc, setText, setVisible } from "../ui/widgets";

let page: ZmlRequester | null = null;
let hold: HoldState = { kind: "idle" };
let fill: ArcHandle | null = null;
let label: WidgetHandle | null = null;
let sub: WidgetHandle | null = null;
let button: WidgetHandle | null = null;
let stopTick: (() => void) | null = null;
let locked = false;

function render(now: number): void {
  if (!fill) return;
  const progress = holdProgress(hold, now);
  setVisible(fill.widget, progress > 0);
  const angles = sweepAngles(progress);
  fill.setAngles(angles.start, angles.end);
}

function setButtonPressed(pressed: boolean): void {
  if (button) setSrc(button, buttonAsset("lockHold", pressed));
}

function release(): void {
  if (hold.kind !== "holding") return;
  hold = stepHold(hold, { type: "release" });
  if (stopTick) stopTick();
  stopTick = null;
  setButtonPressed(false);
  render(Date.now());
  if (label) setText(label, "Hold to lock", PALETTE.text);
  if (sub) setText(sub, "release to cancel", PALETTE.grey);
}

function confirmLock(): void {
  if (stopTick) stopTick();
  stopTick = null;
  setButtonPressed(false);
  buzz();
  if (label) setText(label, "Locking…", PALETTE.text);
  if (!page) return;
  rpc(page, "system.lockScreen", {})
    .then((out) => {
      if (!page) return;
      locked = out.ok && out.result.locked === true;
      if (locked) {
        if (label) setText(label, "Locked", PALETTE.text);
        if (sub) setText(sub, "your PC screen is locked", PALETTE.grey);
        return;
      }
      hold = { kind: "idle" };
      render(Date.now());
      if (label) setText(label, "Couldn't lock", PALETTE.red);
      if (sub) setText(sub, out.ok ? "not confirmed" : out.error.message, PALETTE.grey);
    })
    .catch((error: unknown) => showFault("system.lockScreen", error));
}

function press(): void {
  if (locked || hold.kind !== "idle") return;
  hold = stepHold(hold, { type: "press", at: Date.now() });
  setButtonPressed(true);
  if (label) setText(label, "Keep holding…", PALETTE.text);
  stopTick = ticker.add((now) => {
    hold = stepHold(hold, { type: "tick", at: now });
    render(now);
    if (hold.kind === "confirmed") {
      confirmLock();
      return false;
    }
    return true;
  });
}

Page(
  BasePage({
    build(): void {
      guarded("lock page", () => {
        page = this;
        hold = { kind: "idle" };
        locked = false;
        arc(240, 240, 200, 14, PALETTE.track, 0, 359.5);
        fill = arc(240, 240, 200, 14, PALETTE.red, 270, 270);
        setVisible(fill.widget, false);
        button = image(buttonAsset("lockHold"), 240, 206, BUTTONS.lockHold.size);
        label = line(300, "Hold to lock", 30);
        sub = line(342, "release to cancel", 19, PALETTE.grey);
        button.addEventListener(event.CLICK_DOWN, press);
        button.addEventListener(event.CLICK_UP, release);
        button.addEventListener(event.MOVE_OUT, release);
      });
    },

    onDestroy(): void {
      ticker.clear();
      page = null;
      fill = null;
      label = null;
      sub = null;
      button = null;
      stopTick = null;
    },
  })
);
