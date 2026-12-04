/**
 * What the ESP32 LED panels (hardware/esp32_minifig) should show for the app's current state.
 * The panels only know the Classic Minifigure; for anything else they run their own demo loop.
 */

/** Set id of the minifigure build in SETS. */
export const LED_SET_ID = 'HB-MINIFIG';

/** LDraw piece -> name the sketch knows (same names as scripts/export-esp32-minifig.mjs). */
const PIECE_NAMES: Record<string, LedPiece> = {
  'parts/holobench-legs.dat': 'legs',
  'parts/holobench-torso.dat': 'torso',
  'parts/holobench-right-arm.dat': 'arm_r',
  'parts/holobench-left-arm.dat': 'arm_l',
  'parts/3626bp01.dat': 'head',
};

export type LedPiece = 'legs' | 'torso' | 'arm_r' | 'arm_l' | 'head';
/** One command line for the sketch. */
export type LedCommand = LedPiece | 'all' | 'idle';

export interface LedState {
  freeBuild: boolean;
  /** Id of the loaded set, or null while none is loaded. */
  setId: string | null;
  mode: 'build' | 'built';
  complete: boolean;
  /** LDraw name of the piece in the user's hand (build mode, not complete). */
  heldPiece: string | null;
}

export function ledCommandFor(s: LedState): LedCommand {
  if (s.freeBuild || s.setId !== LED_SET_ID) return 'idle';
  if (s.mode === 'built' || s.complete) return 'all';
  return (s.heldPiece && PIECE_NAMES[s.heldPiece]) || 'idle';
}
