import { BasePage } from "@zeppos/zml/base-page";
import { back } from "@zos/router";
import { createKeyboard, deleteKeyboard, inputType, prop } from "@zos/ui";
import { truncate } from "@zpr/client-core/format";
import type { ZmlRequester } from "../../transport/zml-transport";
import { PALETTE } from "../lib/palette";
import { replyBody } from "../lib/reply-view";
import type { ReplyWatch } from "../lib/reply-watch";
import { REPLY_POLL_INTERVAL_MS, startReplyWatch, stepReplyWatch } from "../lib/reply-watch";
import type { WatchPhase } from "../lib/thread-screen";
import { DELIVERED_FLASH_MS, threadScreen } from "../lib/thread-screen";
import type { ThreadDraftState } from "../lib/thread-state";
import {
  acceptsThreadResult,
  beginSend,
  bindThreadResults,
  canSend,
  clearDraft,
  completeSend,
  composeDraft,
  initialThreadState,
  nextCannedPrompt,
} from "../lib/thread-state";
import { buzz, clock, rpc } from "../ui/chrome";
import { guarded, showFault } from "../ui/fault";
import { ticker } from "../ui/motion";
import type { Orb } from "../ui/orb";
import { createOrb } from "../ui/orb";
import { screen } from "../ui/screen";
import type { ContainerHandle, WidgetHandle } from "../ui/widgets";
import {
  Layer,
  line,
  measureText,
  onTap,
  pillButton,
  roundButton,
  scrollContainer,
  setText,
  setVisible,
  text,
} from "../ui/widgets";

const CANNED_PROMPTS = [
  "What is your status?",
  "Summarize your progress so far.",
  "Stop what you are doing and report.",
] as const;

const REPLY_TEXT_SIZE = 23;
const REPLY_WIDTH = 348;

type View = "main" | "reply" | "menu";

type Widgets = {
  orb: Orb;
  orbSmall: Orb;
  main: Layer;
  title: WidgetHandle;
  label: WidgetHandle;
  sub: WidgetHandle;
  draft: WidgetHandle;
  menuButton: WidgetHandle;
  mic: WidgetHandle;
  redo: WidgetHandle;
  leave: WidgetHandle;
  send: WidgetHandle;
  check: WidgetHandle;
  reply: Layer;
  replyContainer: ContainerHandle;
  replyText: WidgetHandle;
  menu: Layer;
};

let page: ZmlRequester | null = null;
let ui: Widgets | null = null;
let threadId = "";
let threadTitle = "Thread";
let draft: ThreadDraftState = initialThreadState("");
let cannedIndex = -1;
let pageInstance = 0;
let view: View = "main";

let watchPhase: WatchPhase = "none";
let replyWatch: ReplyWatch | null = null;
let deliveredAt = 0;
/** Latest assistant reply seen before the current prompt; undefined until first loaded. */
let baseline: string | null | undefined;
let shownView: View | null = null;
/** Bumped whenever the reply view is filled, so an older manual read cannot overwrite it. */
let replyGeneration = 0;
let timers: number[] = [];
let stopClock: (() => void) | null = null;

function parseParams(params: unknown): { id: string; title: string } {
  if (typeof params !== "string") return { id: "", title: "Thread" };
  try {
    const parsed = JSON.parse(params) as unknown;
    if (typeof parsed !== "object" || parsed === null) return { id: "", title: "Thread" };
    const record = parsed as Record<string, unknown>;
    return {
      id: typeof record.id === "string" ? record.id : "",
      title: typeof record.title === "string" ? record.title : "Thread",
    };
  } catch {
    return { id: "", title: "Thread" };
  }
}

function later(fn: () => void, ms: number): void {
  timers.push(setTimeout(fn, ms));
}

function clearTimers(): void {
  for (const id of timers) {
    clearTimeout(id);
    clearInterval(id);
  }
  timers = [];
}

function render(): void {
  if (!ui) return;
  if (view !== shownView) {
    shownView = view;
    ui.main.setVisible(view === "main");
    ui.reply.setVisible(view === "reply");
    ui.menu.setVisible(view === "menu");
  }
  if (view !== "main") {
    ui.orb.setVisible(false);
    ui.orbSmall.setVisible(false);
    return;
  }

  const spec = threadScreen(draft, watchPhase, Date.now() - deliveredAt);
  ui.orb.setVisible(!spec.compact);
  ui.orbSmall.setVisible(spec.compact);
  ui.orb.setMode(spec.orbMode);

  setText(ui.label, spec.label);
  setText(ui.sub, spec.sub, PALETTE.grey);
  setVisible(ui.label, !spec.compact);
  setVisible(ui.title, !spec.compact);
  setVisible(ui.draft, spec.draftText !== null);
  if (spec.draftText !== null) setText(ui.draft, `“${truncate(spec.draftText, 180)}”`);

  setVisible(ui.mic, spec.left === "mic");
  setVisible(ui.redo, spec.left === "redo");
  setVisible(ui.leave, spec.right === "leave");
  setVisible(ui.send, spec.right === "send" && canSend(draft));
  setVisible(ui.check, spec.right === "check");
}

function stopWatching(): void {
  clearTimers();
  replyWatch = null;
  watchPhase = "none";
}

function compose(value: string): void {
  try {
    stopWatching();
    draft = composeDraft(draft, value);
    view = "main";
    render();
  } catch {
    if (ui) setText(ui.sub, "Prompt must be 1–2000 characters", PALETTE.red);
  }
}

// Request VOICE directly. keyboard.checkVoiceInputAvailable() describes custom keyboard
// widgets, not app pages: it returns false on an Active 2 whose dictation works.
function openKeyboard(voice: boolean): void {
  try {
    createKeyboard({
      inputType: voice ? inputType.VOICE : inputType.CHAR,
      text: voice ? "" : (draft.draftText ?? ""),
      onComplete: (_ele, result) => {
        deleteKeyboard();
        const value = typeof result.data === "string" ? result.data.trim() : "";
        if (value.length > 0) compose(value);
      },
      onCancel: () => deleteKeyboard(),
    });
  } catch {
    if (voice) {
      if (ui) setText(ui.sub, "Voice unavailable — typing instead", PALETTE.red);
      openKeyboard(false);
    } else if (ui) {
      setText(ui.sub, "Keyboard unavailable", PALETTE.red);
    }
  }
}

function canned(): void {
  const next = nextCannedPrompt(CANNED_PROMPTS, cannedIndex);
  cannedIndex = next.index;
  view = "main";
  if (next.text === null) {
    draft = clearDraft(draft);
    render();
    return;
  }
  compose(next.text);
}

function showReply(body: string): void {
  if (!ui) return;
  const height = measureText(body, REPLY_TEXT_SIZE, REPLY_WIDTH) + screen.s(40);
  ui.replyText.setProperty(prop.MORE, {
    x: 0,
    y: 0,
    w: screen.s(REPLY_WIDTH),
    h: height,
    text: body,
  });
  view = "reply";
  render();
}

function loadReply(): void {
  if (!page || !threadId) return;
  showReply("Checking…");
  const binding = bindThreadResults(draft);
  replyGeneration += 1;
  const generation = replyGeneration;
  rpc(page, "t3.getReply", { threadId })
    .then((out) => {
      if (!acceptsThreadResult(binding, draft) || view !== "reply") return;
      if (generation !== replyGeneration) return;
      if (!out.ok) {
        showReply(out.error.message);
        return;
      }
      baseline = out.result.reply?.text ?? null;
      showReply(replyBody(out.result.reply?.text ?? null, out.result.state));
    })
    .catch((error: unknown) => showFault("t3.getReply", error));
}

function poll(): void {
  if (!page || !replyWatch) return;
  const binding = bindThreadResults(draft);
  const watch = replyWatch;
  rpc(page, "t3.getReply", { threadId })
    .then((out) => {
      if (!acceptsThreadResult(binding, draft) || replyWatch !== watch) return;
      const step = stepReplyWatch(
        watch,
        out.ok ? { ok: true, result: out.result } : { ok: false },
        Date.now()
      );
      switch (step.kind) {
        case "continue":
          replyWatch = step.watch;
          later(poll, REPLY_POLL_INTERVAL_MS);
          return;
        case "ready":
          stopWatching();
          replyGeneration += 1;
          baseline = step.reply;
          draft = clearDraft(draft);
          buzz();
          showReply(replyBody(step.reply, step.state));
          return;
        case "timeout":
        case "failed":
          stopWatching();
          watchPhase = step.kind;
          render();
      }
    })
    .catch((error: unknown) => showFault("t3.getReply", error));
}

/** After a real delivery receipt: flash "Delivered", then follow the thread until it replies. */
function startWatching(): void {
  stopWatching();
  deliveredAt = Date.now();
  watchPhase = "delivered";
  replyWatch = startReplyWatch(deliveredAt, baseline);
  later(() => {
    watchPhase = "thinking";
    render();
    timers.push(setInterval(render, 1000));
  }, DELIVERED_FLASH_MS);
  later(poll, REPLY_POLL_INTERVAL_MS);
}

function send(): void {
  if (!page || !canSend(draft)) return;
  const started = beginSend(draft);
  draft = started.state;
  if (!started.request) return;
  const { id, text: promptText } = started.request;
  render();
  const binding = bindThreadResults(draft);
  const deliver = (): void => {
    if (!page) return;
    rpc(page, "t3.sendPrompt", { threadId, text: promptText }, id)
      .then((out) => {
        if (!acceptsThreadResult(binding, draft)) return;
        draft = completeSend(draft, id, out, binding);
        if (draft.lifecycle === "delivered") startWatching();
        render();
      })
      .catch((error: unknown) => showFault("t3.sendPrompt", error));
  };
  if (baseline !== undefined) {
    deliver();
    return;
  }
  // Without a baseline the reply watcher cannot tell the old answer from the new one.
  rpc(page, "t3.getReply", { threadId })
    .then((out) => {
      if (!acceptsThreadResult(binding, draft)) return;
      // The draft may have been replaced or cleared while the lookup was in flight.
      if (draft.lifecycle !== "sending" || draft.requestId !== id) return;
      if (out.ok) baseline = out.result.reply?.text ?? null;
      deliver();
    })
    .catch((error: unknown) => showFault("t3.getReply", error));
}

function loadBaseline(): void {
  if (!page || !threadId) return;
  const binding = bindThreadResults(draft);
  rpc(page, "t3.getReply", { threadId })
    .then((out) => {
      if (!acceptsThreadResult(binding, draft) || !out.ok || baseline !== undefined) return;
      baseline = out.result.reply?.text ?? null;
    })
    .catch((error: unknown) => showFault("t3.getReply", error));
}

function buildWidgets(): Widgets {
  const main = new Layer();
  const orb = createOrb(240, 214, "lg", true);
  const orbSmall = createOrb(240, 104, "sm", false);
  const title = main.add(line(74, truncate(threadTitle, 30), 19, PALETTE.grey));
  const label = main.add(line(298, "", 30));
  const sub = main.add(line(342, "", 19, PALETTE.grey));
  const draftText = main.add(text(70, 148, 340, 150, "", { size: 27 }));
  onTap(draftText, () => openKeyboard(false));
  const menuButton = main.add(
    roundButton("menu", 372, 112, () => {
      view = "menu";
      render();
    })
  );
  const mic = main.add(roundButton("mic", 162, 396, () => openKeyboard(true)));
  const redo = main.add(roundButton("redo", 162, 396, () => openKeyboard(true)));
  const leave = main.add(roundButton("leave", 318, 396, () => back()));
  const sendButton = main.add(roundButton("send", 318, 396, () => send()));
  const check = main.add(roundButton("check", 318, 396, () => loadReply()));

  const reply = new Layer();
  reply.add(line(92, "REPLY", 18, PALETTE.accent));
  const replyContainer = reply.add(scrollContainer(66, 124, REPLY_WIDTH, 224));
  const replyText = text(0, 0, REPLY_WIDTH, 224, "", {
    size: REPLY_TEXT_SIZE,
    alignH: "left",
    parent: replyContainer,
  });
  reply.add(roundButton("mic", 162, 410, () => openKeyboard(true)));
  reply.add(
    roundButton("check", 318, 410, () => {
      view = "main";
      render();
    })
  );

  const menu = new Layer();
  menu.add(line(70, "Options", 24, PALETTE.grey));
  menu.add(pillButton("Type", 150, () => openKeyboard(false)));
  menu.add(pillButton("Quick prompt", 232, () => canned()));
  menu.add(pillButton("Read reply", 314, () => loadReply()));
  menu.add(
    pillButton("Close", 396, () => {
      view = "main";
      render();
    })
  );
  reply.setVisible(false);
  menu.setVisible(false);

  return {
    orb,
    orbSmall,
    main,
    title,
    label,
    sub,
    draft: draftText,
    menuButton,
    mic,
    redo,
    leave,
    send: sendButton,
    check,
    reply,
    replyContainer,
    replyText,
    menu,
  };
}

Page(
  BasePage({
    onInit(params: unknown): void {
      const parsed = parseParams(params);
      threadId = parsed.id;
      threadTitle = parsed.title;
      pageInstance += 1;
      draft = initialThreadState(parsed.id, pageInstance);
      cannedIndex = -1;
      view = "main";
      watchPhase = "none";
      replyWatch = null;
      baseline = undefined;
      shownView = null;
    },

    build(): void {
      guarded("thread page", () => {
        page = this;
        stopClock = clock();
        ui = buildWidgets();
        render();
        loadBaseline();
      });
    },

    onDestroy(): void {
      if (page === this) draft = { ...draft, instance: null };
      clearTimers();
      ticker.clear();
      ui?.orb.stop();
      ui?.orbSmall.stop();
      if (stopClock) stopClock();
      replyWatch = null;
      page = null;
      ui = null;
      try {
        deleteKeyboard();
      } catch {
        // The keyboard may already be closed by its completion callback.
      }
    },
  })
);
