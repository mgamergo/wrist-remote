import { align, createWidget, event, getTextLayout, prop, text_style, widget } from "@zos/ui";
import type { ButtonName } from "../lib/asset-catalog";
import { BUTTONS, buttonAsset } from "../lib/asset-catalog";
import { PALETTE } from "../lib/palette";
import { screen } from "./screen";

export type WidgetHandle = {
  setProperty(property: number, value: unknown): unknown;
  addEventListener(eventType: number, listener: (info: { x: number; y: number }) => void): void;
};

export type ContainerHandle = WidgetHandle & {
  createWidget(type: number, options: Record<string, unknown>): unknown;
};

type WidgetFactory = (type: number, options: Record<string, unknown>) => unknown;

// The official v4 typings over-brand widget tokens and reject the flat option objects
// that the runtime and Zepp's own JavaScript samples use. Keep that boundary here.
const createFlat = createWidget as unknown as WidgetFactory;

function create(
  type: number,
  options: Record<string, unknown>,
  parent?: ContainerHandle
): WidgetHandle {
  const factory: WidgetFactory = parent ? (t, o) => parent.createWidget(t, o) : createFlat;
  return factory(type, options) as WidgetHandle;
}

export type TextOptions = {
  size?: number;
  color?: number;
  alignH?: "left" | "center";
  wrap?: boolean;
  parent?: ContainerHandle;
};

/** Text box in design coordinates. */
export function text(
  x: number,
  y: number,
  w: number,
  h: number,
  value: string,
  options: TextOptions = {}
): WidgetHandle {
  return create(
    widget.TEXT,
    {
      x: options.parent ? screen.s(x) : screen.x(x),
      y: options.parent ? screen.s(y) : screen.y(y),
      w: screen.s(w),
      h: screen.s(h),
      text: value,
      text_size: screen.s(options.size ?? 24),
      color: options.color ?? PALETTE.text,
      align_h: options.alignH === "left" ? align.LEFT : align.CENTER_H,
      align_v: align.TOP,
      text_style: (options.wrap ?? true) ? text_style.WRAP : text_style.ELLIPSIS,
    },
    options.parent
  );
}

/** Full-width centred line of text. */
export function line(
  y: number,
  value: string,
  size: number,
  color: number = PALETTE.text
): WidgetHandle {
  return text(0, y, 480, Math.round(size * 1.5), value, { size, color, wrap: false });
}

export function measureText(value: string, size: number, width: number): number {
  return getTextLayout(value, {
    text_size: screen.s(size),
    text_width: screen.s(width),
    wrapped: 1,
  }).height;
}

/** Image centred on a design point; `size` is the design size the asset was rendered at. */
export function image(src: string, cx: number, cy: number, size: number): WidgetHandle {
  const px = screen.s(size);
  return create(widget.IMG, {
    x: screen.x(cx) - Math.round(px / 2),
    y: screen.y(cy) - Math.round(px / 2),
    w: px,
    h: px,
    src,
  });
}

/** Round icon button from the generated asset catalog, centred on a design point. */
export function roundButton(
  name: ButtonName,
  cx: number,
  cy: number,
  onClick: () => void
): WidgetHandle {
  const px = screen.s(BUTTONS[name].size);
  return create(widget.BUTTON, {
    x: screen.x(cx) - Math.round(px / 2),
    y: screen.y(cy) - Math.round(px / 2),
    w: px,
    h: px,
    normal_src: buttonAsset(name),
    press_src: buttonAsset(name, true),
    click_func: onClick,
  });
}

/** Pill-shaped text button used for menus. */
export function pillButton(
  label: string,
  cy: number,
  onClick: () => void,
  tone: "card" | "red" = "card"
): WidgetHandle {
  const h = screen.s(72);
  return create(widget.BUTTON, {
    x: screen.x(90),
    y: screen.y(cy) - Math.round(h / 2),
    w: screen.s(300),
    h,
    radius: Math.round(h / 2),
    text: label,
    text_size: screen.s(26),
    color: PALETTE.text,
    normal_color: tone === "red" ? PALETTE.red : PALETTE.card2,
    press_color: tone === "red" ? PALETTE.redPressed : PALETTE.card2Pressed,
    click_func: onClick,
  });
}

export type ArcHandle = { widget: WidgetHandle; setAngles(start: number, end: number): void };

/** ARC centred on a design point; angles in degrees from 3 o'clock. */
export function arc(
  cx: number,
  cy: number,
  radius: number,
  lineWidth: number,
  color: number,
  start: number,
  end: number
): ArcHandle {
  const r = screen.s(radius);
  const w = screen.s(lineWidth);
  const box = {
    x: screen.x(cx) - r - w,
    y: screen.y(cy) - r - w,
    w: (r + w) * 2,
    h: (r + w) * 2,
  };
  const arcWidget = create(widget.ARC, {
    ...box,
    radius: r,
    start_angle: start,
    end_angle: end,
    line_width: w,
    color,
  });
  return {
    widget: arcWidget,
    setAngles(nextStart: number, nextEnd: number): void {
      arcWidget.setProperty(prop.MORE, { ...box, start_angle: nextStart, end_angle: nextEnd });
    },
  };
}

export function circle(cx: number, cy: number, radius: number, color: number): WidgetHandle {
  return create(widget.CIRCLE, {
    center_x: screen.x(cx),
    center_y: screen.y(cy),
    radius: screen.s(radius),
    color,
  });
}

export function scrollContainer(x: number, y: number, w: number, h: number): ContainerHandle {
  return create(widget.VIEW_CONTAINER, {
    x: screen.x(x),
    y: screen.y(y),
    w: screen.s(w),
    h: screen.s(h),
    scroll_enable: 1,
  }) as ContainerHandle;
}

export function createList(options: Record<string, unknown>): WidgetHandle {
  return create(widget.SCROLL_LIST, options);
}

export function setText(target: WidgetHandle, value: string, color?: number): void {
  if (color !== undefined) target.setProperty(prop.COLOR, color);
  target.setProperty(prop.TEXT, value);
}

export function setVisible(target: WidgetHandle, visible: boolean): void {
  target.setProperty(prop.VISIBLE, visible);
}

export function setSrc(target: WidgetHandle, src: string): void {
  target.setProperty(prop.SRC, src);
}

export function onTap(target: WidgetHandle, handler: () => void): void {
  target.addEventListener(event.CLICK_UP, () => handler());
}

/** A set of widgets shown and hidden together. */
export class Layer {
  private readonly members: WidgetHandle[] = [];
  private shown = true;

  add<T extends WidgetHandle>(member: T): T {
    this.members.push(member);
    if (!this.shown) setVisible(member, false);
    return member;
  }

  setVisible(visible: boolean): void {
    this.shown = visible;
    for (const member of this.members) setVisible(member, visible);
  }
}
