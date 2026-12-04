import { push } from "@zos/router";
import { align, createWidget, prop, text_style, widget } from "@zos/ui";
import { px } from "@zos/utils";
import type { RequestId } from "@zpr/contract/envelope";
import type { ArgsOf, OperationName } from "@zpr/contract/registry";
import type { ZmlRequester } from "../transport/zml-transport";
import { createZmlTransport } from "../transport/zml-transport";
import type { WatchRpcResult } from "./lib/watch-rpc";
import { callWatchRpc } from "./lib/watch-rpc";

export const COLORS = {
  text: 0xffffff,
  dim: 0x9e9e9e,
  ok: 0x4caf50,
  err: 0xf44336,
  button: 0x263238,
  buttonPressed: 0x455a64,
} as const;

export type WidgetHandle = {
  setProperty(property: number, value: string | number | boolean | undefined): boolean;
};

function asWidget(value: unknown): WidgetHandle {
  return value as WidgetHandle;
}

// The official v4 typings over-brand widget tokens and do not accept the flat legacy
// options shape that the runtime and official JavaScript examples use. Keep that
// imperfect boundary in one small adapter instead of spreading casts through pages.
type FlatCreateWidget = (type: number, options: Record<string, unknown>) => unknown;
const createFlatWidget = createWidget as unknown as FlatCreateWidget;

export function createUiWidget(type: number, options: Record<string, unknown>): WidgetHandle {
  return asWidget(createFlatWidget(type, options));
}

export function text(
  x: number,
  y: number,
  width: number,
  value: string,
  options: {
    size?: number;
    color?: number;
    alignH?: number;
    height?: number;
    wrap?: boolean;
  } = {}
): WidgetHandle {
  return asWidget(
    createUiWidget(widget.TEXT, {
      x,
      y,
      w: width,
      h: options.height ?? px(220),
      text: value,
      text_size: px(options.size ?? 24),
      color: options.color ?? COLORS.text,
      align_h: options.alignH ?? align.CENTER_H,
      align_v: align.TOP,
      text_style: (options.wrap ?? true) ? text_style.WRAP : text_style.NONE,
    })
  );
}

export function button(
  y: number,
  label: string,
  onClick: () => void,
  options: { color?: number; height?: number } = {}
): WidgetHandle {
  return asWidget(
    createUiWidget(widget.BUTTON, {
      x: px(60),
      y,
      w: px(360),
      h: px(options.height ?? 64),
      text: label,
      text_size: px(26),
      color: COLORS.text,
      normal_color: options.color ?? COLORS.button,
      press_color: COLORS.buttonPressed,
      radius: px(32),
      click_func: onClick,
    })
  );
}

export function title(value: string): WidgetHandle {
  return text(0, px(28), px(480), value, { size: 28, height: px(44), wrap: false });
}

export function setText(target: WidgetHandle, value: string, color?: number): void {
  if (color !== undefined) target.setProperty(prop.COLOR, color);
  target.setProperty(prop.TEXT, value);
}

export function setVisible(target: WidgetHandle, visible: boolean): void {
  target.setProperty(prop.VISIBLE, visible);
}

export function go(url: string, params?: string): void {
  push(params === undefined ? { url } : { url, params });
}

export function rpc<Op extends OperationName>(
  page: ZmlRequester,
  op: Op,
  args: ArgsOf<Op>,
  requestId?: RequestId
): Promise<WatchRpcResult<Op>> {
  return callWatchRpc(createZmlTransport(page), op, args, requestId);
}
