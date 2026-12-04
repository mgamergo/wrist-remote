import { getDeviceInfo } from "@zos/device";
import { makeScreenScale } from "../lib/screen-scale";

const { width, height } = getDeviceInfo();

/** Device-scaled design coordinates; generated assets use the same rounding. */
export const screen = makeScreenScale(width, height);
