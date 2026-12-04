// Runs hand detection off the main thread, so the 3D view keeps drawing while a camera frame is
// being processed. The main thread (hand.ts) sends one frame at a time and waits for its result.
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { type WorkerReply, type WorkerRequest, createLandmarker, toDetection } from './handDetect';

let landmarker: HandLandmarker | null = null;
const reply = (m: WorkerReply) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === 'init') {
    try {
      landmarker = await createLandmarker(msg.base, true);
      reply({ type: 'ready' });
    } catch (err) {
      reply({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  try {
    if (!landmarker) throw new Error('Hand model not loaded');
    const t0 = performance.now();
    const detection = toDetection(landmarker.detectForVideo(msg.bitmap, msg.time));
    reply({ type: 'result', detection, ms: performance.now() - t0 });
  } catch (err) {
    reply({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  } finally {
    msg.bitmap.close();
  }
};
