import { BasePage } from "@zeppos/zml/base-page";
import { SCROLL_MODE_FREE, scrollTo, setScrollMode } from "@zos/page";
// Namespace access keeps the API_LEVEL 4.2-only keyboard object feature-detectable on 4.0.
import * as zosUi from "@zos/ui";
import { px } from "@zos/utils";
import { truncate } from "@zpr/client-core/format";
import type { ZmlRequester } from "../../transport/zml-transport";
import { formatReply } from "../lib/reply-view";
import type { ThreadDraftState } from "../lib/thread-state";
import {
  acceptsThreadResult,
  beginSend,
  bindThreadResults,
  canSend,
  clearDraft,
  completeSend,
  composeDraft,
  draftStatusText,
  initialThreadState,
  nextCannedPrompt,
} from "../lib/thread-state";
import { shouldTryVoiceInput } from "../lib/voice-input";
import type { WidgetHandle } from "../ui";
import { button, COLORS, rpc, setText, setVisible, text, title } from "../ui";

const CANNED_PROMPTS = [
  "What is your status?",
  "Summarize your progress so far.",
  "Stop what you are doing and report.",
] as const;

let page: ZmlRequester | null = null;
let body: WidgetHandle | null = null;
let sendButton: WidgetHandle | null = null;
let threadId = "";
let threadTitle = "Thread";
let draft: ThreadDraftState = initialThreadState("");
let cannedIndex = -1;
let pageInstance = 0;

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

function say(value: string, color: number = COLORS.text): void {
  if (body) setText(body, value, color);
}

function renderDraft(scrollIntoView = false): void {
  const status = draftStatusText(draft);
  const color =
    draft.lifecycle === "delivered"
      ? COLORS.ok
      : draft.lifecycle === "retryable" || draft.lifecycle === "delivery_unknown"
        ? COLORS.err
        : COLORS.text;
  say(truncate(status, 500), color);
  if (sendButton) setVisible(sendButton, canSend(draft));
  if (scrollIntoView) scrollTo({ y: -px(250) });
}

function compose(value: string): void {
  try {
    draft = composeDraft(draft, value);
    renderDraft();
  } catch {
    say("Prompt must be 1–2000 characters", COLORS.err);
  }
}

function voiceChecker(): (() => boolean) | undefined {
  const api = zosUi.keyboard;
  if (!api || typeof api.checkVoiceInputAvailable !== "function") return undefined;
  return () => api.checkVoiceInputAvailable();
}

function openKeyboard(voice: boolean): void {
  if (voice && !shouldTryVoiceInput(voiceChecker())) {
    say("Voice unavailable — typing instead", COLORS.err);
    openKeyboard(false);
    return;
  }
  try {
    zosUi.createKeyboard({
      inputType: voice ? zosUi.inputType.VOICE : zosUi.inputType.CHAR,
      text: draft.draftText ?? "",
      onComplete: (_ele, result) => {
        zosUi.deleteKeyboard();
        const value = typeof result.data === "string" ? result.data.trim() : "";
        if (value.length > 0) compose(value);
      },
      onCancel: () => zosUi.deleteKeyboard(),
    });
  } catch {
    if (voice) {
      say("Voice unavailable — typing instead", COLORS.err);
      openKeyboard(false);
    } else {
      say("Keyboard unavailable", COLORS.err);
    }
  }
}

function canned(): void {
  const next = nextCannedPrompt(CANNED_PROMPTS, cannedIndex);
  cannedIndex = next.index;
  if (next.text === null) {
    draft = clearDraft(draft);
    renderDraft();
    return;
  }
  compose(next.text);
}

function send(): void {
  if (!page || !canSend(draft)) return;
  const started = beginSend(draft);
  draft = started.state;
  if (!started.request) return;
  const { id, text: promptText } = started.request;
  renderDraft();
  const binding = bindThreadResults(draft);
  void rpc(page, "t3.sendPrompt", { threadId, text: promptText }, id).then((out) => {
    if (!acceptsThreadResult(binding, draft)) return;
    draft = completeSend(draft, id, out, binding);
    renderDraft(true);
  });
}

function loadReply(): void {
  if (!page || !threadId) return;
  say("Checking…");
  const binding = bindThreadResults(draft);
  void rpc(page, "t3.getReply", { threadId }).then((out) => {
    if (!acceptsThreadResult(binding, draft)) return;
    if (!out.ok) {
      say(out.error.message, COLORS.err);
    } else {
      say(formatReply(out.result), COLORS.text);
    }
    scrollTo({ y: -px(250) });
  });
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
    },

    build(): void {
      page = this;
      setScrollMode({ mode: SCROLL_MODE_FREE });
      title(truncate(threadTitle, 16));
      button(px(115), "🎙 Dictate", () => openKeyboard(true));
      button(px(190), "⌨ Type", () => openKeyboard(false));
      button(px(265), "Canned", () => canned());
      sendButton = button(px(340), "Send ➤", () => send());
      button(px(415), "↻ Reply", () => loadReply());
      body = text(0, px(500), px(480), "", { size: 22, height: px(330) });
      renderDraft();
    },

    onDestroy(): void {
      if (page === this) draft = { ...draft, instance: null };
      page = null;
      body = null;
      sendButton = null;
      try {
        zosUi.deleteKeyboard();
      } catch {
        // The keyboard may already be closed by its completion callback.
      }
    },
  })
);
