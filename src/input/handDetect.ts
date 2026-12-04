import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { Point3 } from './handMath';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/** What one detection gives the app: per hand, image and world landmarks and its left/right label. */
export interface Detection {
  landmarks: Point3[][];
  worldLandmarks: Point3[][];
  handedness: Array<Array<{ categoryName: string }>>;
}

/** Messages to the hand worker (handWorker.ts) and back. */
export type WorkerRequest =
  | { type: 'init'; base: string }
  | { type: 'frame'; bitmap: ImageBitmap; time: number };
export type WorkerReply =
  | { type: 'ready' }
  | { type: 'error'; message: string }
  | { type: 'result'; detection: Detection; ms: number };

/**
 * Loads the hand model from `base` (where the MediaPipe wasm files are served). Tries the GPU
 * first and falls back to the CPU. `useModule`: load the wasm as an ES module (module workers).
 */
export async function createLandmarker(base: string, useModule: boolean): Promise<HandLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(base, useModule);
  const options = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  let landmarker: HandLandmarker;
  try {
    landmarker = await HandLandmarker.createFromOptions(fileset, options('GPU'));
  } catch {
    landmarker = await HandLandmarker.createFromOptions(fileset, options('CPU'));
  }
  warmUp(landmarker);
  return landmarker;
}

/**
 * The first detection on the GPU compiles its shaders, which can stall the graphics for a second or
 * more. Running it on a blank frame now does that during "Starting camera and model…" instead of
 * mid-build. Timestamps 1 and 2 stay below any real frame's (performance.now() at the first frame).
 */
function warmUp(landmarker: HandLandmarker) {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(640, 480) : document.createElement('canvas');
  if (!(canvas instanceof OffscreenCanvas)) Object.assign(canvas, { width: 640, height: 480 });
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return;
  ctx.fillStyle = '#404040';
  ctx.fillRect(0, 0, 640, 480);
  try {
    landmarker.detectForVideo(canvas, 1);
    landmarker.detectForVideo(canvas, 2);
  } catch {
    // Warming up is only an optimisation.
  }
}

/** Copies the plain data out of a MediaPipe result, so it can be posted between threads. */
export function toDetection(r: { landmarks: Point3[][]; worldLandmarks: Point3[][]; handedness: Array<Array<{ categoryName: string }>> }): Detection {
  return {
    landmarks: r.landmarks.map((hand) => hand.map(({ x, y, z }) => ({ x, y, z }))),
    worldLandmarks: r.worldLandmarks.map((hand) => hand.map(({ x, y, z }) => ({ x, y, z }))),
    handedness: r.handedness.map((h) => h.map(({ categoryName }) => ({ categoryName }))),
  };
}
