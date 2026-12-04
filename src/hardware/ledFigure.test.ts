import { describe, expect, it } from 'vitest';
import packed from '../../public/ldraw/models/holobench-classic-minifigure.mpd?raw';
import mesh from '../../hardware/esp32_minifig/minifig_mesh.h?raw';
import { LED_SET_ID, type LedState, ledCommandFor } from './ledFigure';

const building = (heldPiece: string | null): LedState => ({
  freeBuild: false, setId: LED_SET_ID, mode: 'build', complete: false, heldPiece,
});

describe('ledCommandFor', () => {
  it('shows the piece in hand, in the app build order', () => {
    expect([
      'parts/holobench-legs.dat', 'parts/holobench-torso.dat', 'parts/holobench-right-arm.dat',
      'parts/holobench-left-arm.dat', 'parts/3626bp01.dat',
    ].map((p) => ledCommandFor(building(p)))).toEqual(['legs', 'torso', 'arm_r', 'arm_l', 'head']);
  });

  it('shows the whole figure once it is assembled or shown built', () => {
    expect(ledCommandFor({ ...building(null), complete: true })).toBe('all');
    expect(ledCommandFor({ ...building('parts/holobench-legs.dat'), mode: 'built' })).toBe('all');
  });

  it('falls back to the demo loop for other sets, free build and unknown pieces', () => {
    expect(ledCommandFor({ ...building('parts/holobench-legs.dat'), setId: '889-1' })).toBe('idle');
    expect(ledCommandFor({ ...building('parts/holobench-legs.dat'), freeBuild: true })).toBe('idle');
    expect(ledCommandFor({ ...building(null), setId: null })).toBe('idle');
    expect(ledCommandFor(building('parts/3001.dat'))).toBe('idle');
  });

  it('knows every piece of the set, under the names the exported sketch mesh uses', () => {
    const top = packed.split(/^0 FILE /m)[1];
    const pieces = [...top.matchAll(/^1 \S+(?: \S+){12} (\S+)$/gm)].map((m) => m[1]);
    expect(pieces).toHaveLength(5);
    const names = pieces.map((p) => ledCommandFor(building(p)));
    const sketch = /PIECE_NAMES\[MESH_PIECES\] = \{([^}]*)\}/.exec(mesh)![1].match(/"(\w+)"/g)!.map((s) => s.slice(1, -1));
    expect(names).toEqual(sketch);
  });
});
