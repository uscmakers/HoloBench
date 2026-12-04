import type { Point3 } from './handMath';

export type Gesture = 'none' | 'open' | 'pinch' | 'middle' | 'fist' | 'palm' | 'grasp' | 'point';

export interface GestureMetrics {
  /** Thumb tip to index tip, divided by palm length. */
  index: number;
  /** Thumb tip to middle tip, divided by palm length. */
  middle: number;
  /** Index tip to wrist, divided by palm length. Small = index curled into the palm (a fist, not a pinch). */
  indexReach: number;
  /** Average fingertip-to-wrist distance, divided by palm length. Small = fingers curled. */
  curl: number;
  /** Index tip to pinky tip, divided by palm length. Large = fingers fanned out. */
  spread: number;
  /** How many of the four fingers are straight (tip clearly farther from the wrist than the middle joint). */
  extended: number;
  /** All five fingertips are gathered into a grasp. */
  grasping: boolean;
  /** Index extended while the other three fingers are curled. */
  pointing: boolean;
}

const dist = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const EXTENDED_RATIO = 1.15;

/** Size-independent measurements from MediaPipe world landmarks (meters). */
export function measure(world: Point3[]): GestureMetrics {
  const palm = Math.max(dist(world[0], world[9]), 1e-6);
  const curl = [8, 12, 16, 20].reduce((s, i) => s + dist(world[i], world[0]), 0) / 4 / palm;
  const fingerExtended = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([tip, pip]) =>
    dist(world[tip], world[0]) > dist(world[pip], world[0]) * EXTENDED_RATIO,
  );
  const tips = [4, 8, 12, 16, 20].map((i) => world[i]);
  let maxTipGap = 0;
  for (let i = 0; i < tips.length; i++) {
    for (let j = i + 1; j < tips.length; j++) maxTipGap = Math.max(maxTipGap, dist(tips[i], tips[j]));
  }
  return {
    index: dist(world[4], world[8]) / palm,
    middle: dist(world[4], world[12]) / palm,
    indexReach: dist(world[8], world[0]) / palm,
    curl,
    spread: dist(world[8], world[20]) / palm,
    // Tip vs middle joint (PIP) of each finger: works at any hand angle, unlike a fixed length.
    extended: fingerExtended.filter(Boolean).length,
    grasping: maxTipGap / palm < 0.58,
    pointing: fingerExtended[0] && !fingerExtended[1] && !fingerExtended[2] && !fingerExtended[3] &&
      dist(world[4], world[8]) / palm > 0.4,
  };
}

export interface GestureThresholds {
  pinchClose: number;
  pinchOpen: number;
  fistBelow: number;
  fistAbove: number;
  /** Open palm (menu): at least `palmFingers` fingers straight and fanned out wider than `palmSpread`. */
  palmSpread: number;
  palmSpreadRelease: number;
  palmFingers: number;
  /** Sanity floor on how open the hand is overall. */
  palmCurl: number;
}

/**
 * A pinch whose index tip reaches at least this far out (palm lengths) and whose middle tip is at
 * least CLEAR_PINCH_GAP farther from the thumb than the index tip counts as a pinch even when the
 * other fingers are curled, which otherwise reads as a grasp or a fist.
 */
const PINCH_REACH = 1.15;
const CLEAR_PINCH_GAP = 0.12;

/** Pinch thresholds for the hand turning the view: easier to start, slower to let go. */
export const VIEW_PINCH = { pinchClose: 0.4, pinchOpen: 0.58 };

export const DEFAULT_THRESHOLDS: GestureThresholds = {
  pinchClose: 0.3,
  pinchOpen: 0.45,
  fistBelow: 1.15,
  fistAbove: 1.35,
  palmSpread: 0.95,
  palmSpreadRelease: 0.8,
  palmFingers: 4,
  palmCurl: 1.45,
};

/**
 * Raw gesture for one frame. `current` gives hysteresis: a gesture already held
 * uses the looser "release" threshold, so noise near a threshold doesn't flicker.
 */
export function classify(m: GestureMetrics, current: Gesture, t: GestureThresholds = DEFAULT_THRESHOLDS): Gesture {
  const fist = m.curl < (current === 'fist' ? t.fistAbove : t.fistBelow);
  const indexPinch = m.index < (current === 'pinch' ? t.pinchOpen : t.pinchClose);
  // Thumb on index with the index reaching out and the middle finger apart: a pinch, whatever the rest do.
  if (indexPinch && m.indexReach > PINCH_REACH && m.middle > m.index + CLEAR_PINCH_GAP) return 'pinch';
  if (m.grasping) return 'grasp';
  if (fist) return 'fist';
  if (indexPinch) return 'pinch';
  // Middle pinch only counts when the index finger is clearly apart, so a sloppy full pinch isn't misread.
  const middlePinch = m.middle < (current === 'middle' ? t.pinchOpen : t.pinchClose) && m.index > t.pinchOpen;
  if (middlePinch) return 'middle';
  if (m.pointing) return 'point';
  const palm =
    m.extended >= (current === 'palm' ? t.palmFingers - 1 : t.palmFingers) &&
    m.curl > t.palmCurl &&
    m.spread > (current === 'palm' ? t.palmSpreadRelease : t.palmSpread);
  if (palm) return 'palm';
  return 'open';
}

/** Frames a new gesture must persist before it counts (fist is slower so passing through it while moving doesn't trigger). */
const CONFIRM: Record<Gesture, number> = {
  none: 1, open: 2, pinch: 2, middle: 3, fist: 8, palm: 4, grasp: 3, point: 3,
};

/** Debounced gesture state for one hand. */
export class GestureDetector {
  gesture: Gesture = 'none';
  metrics: GestureMetrics | null = null;
  private candidate: Gesture = 'none';
  private count = 0;

  constructor(public thresholds: GestureThresholds = { ...DEFAULT_THRESHOLDS }) {}

  /** Pass null when the hand is not visible. Returns the gesture that just began, if any. */
  update(world: Point3[] | null): Gesture | null {
    if (!world) {
      this.metrics = null;
      this.candidate = 'none';
      this.count = 0;
      if (this.gesture === 'none') return null;
      this.gesture = 'none';
      return 'none';
    }
    this.metrics = measure(world);
    const raw = classify(this.metrics, this.gesture, this.thresholds);
    if (raw === this.gesture) {
      this.candidate = raw;
      this.count = 0;
      return null;
    }
    this.count = raw === this.candidate ? this.count + 1 : 1;
    this.candidate = raw;
    if (this.count < CONFIRM[raw]) return null;
    this.gesture = raw;
    this.count = 0;
    return raw;
  }
}