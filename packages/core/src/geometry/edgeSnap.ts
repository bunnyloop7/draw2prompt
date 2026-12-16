import type { PointPx, RawPoint } from "../types.js";
import { clamp } from "./math.js";

export interface EdgeSnapOptions {
  /** 0 (off) to 100 (strongest edge pull). Default: 50. */
  strengthPct: number;
  /** Minimum Sobel gradient magnitude (0..255 scale) to consider a valid edge. Default: 28. */
  minGradient?: number;
}

function lumaAt(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number
): number {
  const cx = clamp(Math.round(x), 0, width - 1);
  const cy = clamp(Math.round(y), 0, height - 1);
  const idx = (cy * width + cx) * 4;
  const r = rgba[idx] ?? 0;
  const g = rgba[idx + 1] ?? 0;
  const b = rgba[idx + 2] ?? 0;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function sobelMagnitude(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number
): number {
  if (x <= 0 || y <= 0 || x >= width - 1 || y >= height - 1) return 0;
  const tl = lumaAt(rgba, width, height, x - 1, y - 1);
  const tc = lumaAt(rgba, width, height, x, y - 1);
  const tr = lumaAt(rgba, width, height, x + 1, y - 1);
  const ml = lumaAt(rgba, width, height, x - 1, y);
  const mr = lumaAt(rgba, width, height, x + 1, y);
  const bl = lumaAt(rgba, width, height, x - 1, y + 1);
  const bc = lumaAt(rgba, width, height, x, y + 1);
  const br = lumaAt(rgba, width, height, x + 1, y + 1);

  const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
  const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
  return Math.min(255, Math.hypot(gx, gy) / 4);
}

/**
 * Post-drag local Sobel edge snap for closed lassos.
 * - Maps strengthPct (0..100) explicitly to search radius (px), max pull ratio,
 *   and distance-penalty weight so "50%" has a deterministic definition.
 * - Strictly preserves points drawn while Alt/Option was held (altHeld === true).
 */
export function snapLassoToEdges(
  rawPoints: readonly RawPoint[],
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: EdgeSnapOptions
): PointPx[] {
  const strength = clamp(options.strengthPct, 0, 100);
  if (strength <= 0 || rawPoints.length < 3 || width < 3 || height < 3) {
    return rawPoints.map((p) => [p.x, p.y]);
  }

  const t = strength / 100;
  const searchRadius = Math.max(2, Math.round(4 + t * 12)); // 50% -> 10px, 100% -> 16px
  const pullWeight = 0.25 + t * 0.65; // 50% -> 0.575, 100% -> 0.90
  const minGrad = options.minGradient ?? 28;

  const snapped: PointPx[] = [];
  for (const pt of rawPoints) {
    if (pt.altHeld) {
      snapped.push([pt.x, pt.y]);
      continue;
    }

    const ox = clamp(Math.round(pt.x), 1, width - 2);
    const oy = clamp(Math.round(pt.y), 1, height - 2);
    let bestScore = -1;
    let bestX = pt.x;
    let bestY = pt.y;

    const minX = Math.max(1, ox - searchRadius);
    const maxX = Math.min(width - 2, ox + searchRadius);
    const minY = Math.max(1, oy - searchRadius);
    const maxY = Math.min(height - 2, oy + searchRadius);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dist = Math.hypot(x - pt.x, y - pt.y);
        if (dist > searchRadius) continue;
        const grad = sobelMagnitude(rgba, width, height, x, y);
        if (grad < minGrad) continue;
        // Prefer strong edges close to the user's original hand-drawn path
        const proximity = 1 - (dist / (searchRadius + 1)) * (1 - 0.5 * t);
        const score = grad * proximity;
        if (score > bestScore) {
          bestScore = score;
          bestX = x;
          bestY = y;
        }
      }
    }

    if (bestScore > 0) {
      const nx = pt.x + (bestX - pt.x) * pullWeight;
      const ny = pt.y + (bestY - pt.y) * pullWeight;
      snapped.push([nx, ny]);
    } else {
      snapped.push([pt.x, pt.y]);
    }
  }

  return snapped;
}
