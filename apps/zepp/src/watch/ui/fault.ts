import { getDeviceInfo } from "@zos/device";
import { align, createWidget, text_style, widget } from "@zos/ui";

/**
 * Last-resort error screen. A page whose build throws otherwise stays black with no clue,
 * so this draws the error itself. It depends only on @zos/ui and @zos/device so that a
 * fault in the regular UI helpers cannot take it down too.
 */

type FlatCreate = (type: number, options: Record<string, unknown>) => unknown;

function describe(error: unknown): string {
  if (error instanceof Error) {
    const stack = typeof error.stack === "string" ? error.stack : "";
    return `${error.name}: ${error.message}\n${stack}`;
  }
  return String(error);
}

function screenSize(): { width: number; height: number } {
  try {
    const { width, height } = getDeviceInfo();
    if (width > 0 && height > 0) return { width, height };
  } catch {
    // Fall through to the design size.
  }
  return { width: 480, height: 480 };
}

export function showFault(where: string, error: unknown): void {
  const message = `${where}\n${describe(error)}`;
  try {
    const { width, height } = screenSize();
    const inset = Math.round(width * 0.14);
    (createWidget as unknown as FlatCreate)(widget.FILL_RECT, {
      x: 0,
      y: 0,
      w: width,
      h: height,
      color: 0x000000,
    });
    (createWidget as unknown as FlatCreate)(widget.TEXT, {
      x: inset,
      y: inset,
      w: width - inset * 2,
      h: height - inset * 2,
      text: message,
      text_size: 20,
      color: 0xff5a5a,
      align_h: align.CENTER_H,
      align_v: align.TOP,
      text_style: text_style.WRAP,
    });
  } catch {
    // Nothing more we can draw.
  }
}

/** Runs `body`, turning a thrown error into the fault screen. */
export function guarded(where: string, body: () => void): void {
  try {
    body();
  } catch (error) {
    showFault(where, error);
  }
}
