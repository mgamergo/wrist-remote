import type { IconName } from "../../src/watch/lib/asset-catalog";
import type { Shape } from "./raster";
import { arc, disc, polyline, roundedRectOutline, segment, union } from "./raster";

/** Icons drawn in a 24-unit viewbox; they match the SVG symbols in docs/design/watch-redesign.html. */
export const ICON_VIEWBOX = 24;

export function iconShape(name: IconName): Shape {
  switch (name) {
    case "mic":
      return union(
        roundedRectOutline([12, 8.5], [3, 5.5], 3, 1),
        arc([12, 11], 7, 0, 180, 1),
        segment([12, 18], [12, 21], 1)
      );
    case "x":
      return union(segment([6, 6], [18, 18], 1.2), segment([18, 6], [6, 18], 1.2));
    case "send":
      return union(
        segment([12, 19], [12, 5], 1.2),
        polyline(
          [
            [6, 11],
            [12, 5],
            [18, 11],
          ],
          1.2
        )
      );
    case "redo":
      return union(
        arc([12, 11], 8, 45, 315, 1),
        polyline(
          [
            [20, 4],
            [20, 11],
            [13, 11],
          ],
          1
        )
      );
    case "check":
      return polyline(
        [
          [5, 12.5],
          [9.5, 17],
          [19, 7.5],
        ],
        1.5
      );
    case "dots":
      return union(disc([5, 12], 2), disc([12, 12], 2), disc([19, 12], 2));
    case "list":
      return union(
        segment([8, 6], [20, 6], 1),
        segment([8, 12], [20, 12], 1),
        segment([8, 18], [20, 18], 1),
        disc([4, 6], 1.4),
        disc([4, 12], 1.4),
        disc([4, 18], 1.4)
      );
    case "pulse":
      return polyline(
        [
          [3, 12],
          [7, 12],
          [10, 5],
          [14, 19],
          [17, 12],
          [21, 12],
        ],
        1
      );
    case "lock":
      return union(
        roundedRectOutline([12, 16], [7, 5], 2, 1),
        segment([8, 11], [8, 7], 1),
        arc([12, 7], 4, 180, 180, 1),
        segment([16, 7], [16, 11], 1)
      );
  }
}
