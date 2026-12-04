import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS, GestureDetector, classify, measure } from './gestures';
import type { Point3 } from './handMath';

/**
 * Synthetic hand in world units: wrist at origin, middle knuckle 1 unit up (palm length 1).
 * `reach` = fingertip distance from the wrist (about 1.9 open, about 1.0 curled into a fist).
 */
function hand({ index = 0.8, middle = 0.8, reach = 1.9, pinky = 0.8 } = {}): Point3[] {
  const lm: Point3[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  lm[9] = { x: 0, y: 1, z: 0 };
  lm[4] = { x: 0, y: reach, z: 0 }; // thumb tip
  lm[8] = { x: index, y: reach, z: 0 };
  lm[12] = { x: middle, y: reach, z: 0 };
  lm[16] = { x: 0.6, y: reach, z: 0 };
  lm[20] = { x: pinky, y: reach, z: 0 };
  return lm;
}

describe('classify', () => {
  it('recognises open hand, pinch, middle pinch and fist', () => {
    expect(classify(measure(hand()), 'open')).toBe('open');
    expect(classify(measure(hand({ index: 0.1 })), 'open')).toBe('pinch');
    expect(classify(measure(hand({ middle: 0.1 })), 'open')).toBe('middle');
    expect(classify(measure(hand({ reach: 0.6 })), 'open')).toBe('fist');
  });
  it('recognises an open palm only when the fingers fan out', () => {
    expect(classify(measure(hand({ pinky: -0.3 })), 'open')).toBe('palm');
    expect(classify(measure(hand({ pinky: -0.05 })), 'palm')).toBe('palm');
    expect(classify(measure(hand({ pinky: -0.05 })), 'open')).toBe('open');
    expect(classify(measure(hand({ pinky: -0.6, reach: 1.2 })), 'open')).toBe('open');
  });
  it('needs the fingers straight for an open palm', () => {
    const bent = hand({ pinky: -0.6 });
    for (const pip of [6, 10]) bent[pip] = { x: 0, y: 1.8, z: 0 }; // index and middle folded over
    expect(classify(measure(bent), 'open')).toBe('open');
  });
  it('does not read a sloppy full pinch as a middle pinch', () => {
    expect(classify(measure(hand({ index: 0.35, middle: 0.1 })), 'open')).toBe('open');
  });
  it('keeps a pinch until the fingers open past the release threshold', () => {
    expect(classify(measure(hand({ index: 0.4 })), 'pinch')).toBe('pinch');
    expect(classify(measure(hand({ index: 0.4 })), 'open')).toBe('open');
  });
});

describe('GestureDetector', () => {
  it('reports a gesture once, after it is held for a few frames', () => {
    const g = new GestureDetector();
    const started = [hand(), hand(), hand({ index: 0.1 }), hand({ index: 0.1 }), hand({ index: 0.1 })].map((h) =>
      g.update(h),
    );
    expect(started).toEqual([null, 'open', null, 'pinch', null]);
  });
  it('needs a longer hold for a fist, so passing through one does not cancel', () => {
    const g = new GestureDetector();
    g.update(hand());
    g.update(hand());
    for (let i = 0; i < 4; i++) expect(g.update(hand({ reach: 0.6 }))).toBeNull();
    g.update(hand());
    expect(g.gesture).toBe('open');
    let fired = null;
    for (let i = 0; i < 8; i++) fired = g.update(hand({ reach: 0.6 })) ?? fired;
    expect(fired).toBe('fist');
  });
  it('resets when the hand leaves view', () => {
    const g = new GestureDetector();
    g.update(hand({ index: 0.1 }));
    g.update(hand({ index: 0.1 }));
    expect(g.update(null)).toBe('none');
    expect(g.gesture).toBe('none');
  });
});

describe('pinch with the other fingers curled', () => {
  // Thumb and index tips meet out in front; middle, ring and pinky are curled toward the palm.
  function curledPinch(gap = 0.05): Point3[] {
    const lm = hand();
    lm[4] = { x: 0, y: 1.3, z: 0 };
    lm[8] = { x: gap, y: 1.3, z: 0 };
    lm[12] = { x: 0.1, y: 0.85, z: 0 };
    lm[16] = { x: 0.2, y: 0.85, z: 0 };
    lm[20] = { x: 0.3, y: 0.85, z: 0 };
    return lm;
  }

  it('reads as a pinch, not a grasp or a fist', () => {
    const m = measure(curledPinch());
    expect(m.grasping).toBe(true); // the old rule saw a grasp here
    expect(m.curl).toBeLessThan(DEFAULT_THRESHOLDS.fistBelow); // ...and the curl of a fist
    expect(classify(m, 'open')).toBe('pinch');
  });

  it('still reads all five tips together as a grasp, and a curled index as a fist', () => {
    const grasp = hand({ index: 0.1, middle: 0.15, reach: 1.3, pinky: 0.2 });
    grasp[16] = { x: 0.18, y: 1.3, z: 0 };
    expect(classify(measure(grasp), 'open')).toBe('grasp');
    expect(classify(measure(hand({ reach: 0.6, index: 0.1 })), 'open')).toBe('fist');
  });

  it('starts sooner with the view-hand thresholds', () => {
    const loose = curledPinch(0.35);
    loose[12] = { x: 0.15, y: 0.8, z: 0 }; // middle curled a little deeper, clearly apart from the thumb
    const m = measure(loose);
    expect(classify(m, 'open')).not.toBe('pinch');
    expect(classify(m, 'open', { ...DEFAULT_THRESHOLDS, pinchClose: 0.4, pinchOpen: 0.58 })).toBe('pinch');
  });
});
