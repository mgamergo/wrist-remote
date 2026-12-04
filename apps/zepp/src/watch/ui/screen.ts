import { getDeviceInfo } from "@zos/device";
import { DESIGN_SIZE, makeScreenScale } from "../lib/screen-scale";

function deviceSize(): { width: number; height: number } {
  try {
    const { width, height } = getDeviceInfo();
    if (width > 0 && height > 0) return { width, height };
  } catch {
    // Fall through to the design size so layout never collapses to NaN.
  }
  return { width: DESIGN_SIZE, height: DESIGN_SIZE };
}

const { width, height } = deviceSize();

/** Device-scaled design coordinates; generated assets use the same rounding. */
export const screen = makeScreenScale(width, height);
