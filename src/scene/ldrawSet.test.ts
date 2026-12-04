import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LDrawLoader } from 'three/examples/jsm/loaders/LDrawLoader.js';
import { LDrawSetView, SETS } from './ldrawSet';
import packed from '../../public/ldraw/models/holobench-classic-minifigure.mpd?raw';

const info = SETS.find((s) => s.id === 'HB-MINIFIG')!;

async function loadFigure() {
  const model = await new Promise<THREE.Group>((resolve, reject) => {
    const loader = new LDrawLoader();
    // @types/three still declares the older path argument; r169 removed it.
    const parse = loader.parse.bind(loader) as unknown as (
      text: string, onLoad: (model: THREE.Group) => void, onError: (error: unknown) => void,
    ) => void;
    parse(packed, resolve, reject);
  });
  vi.spyOn(LDrawLoader.prototype, 'loadAsync').mockResolvedValue(model);
  const view = new LDrawSetView();
  await view.load(info);
  return view;
}

afterEach(() => vi.restoreAllMocks());

describe('Classic Minifigure set', () => {
  it('loads exactly five assembled pieces in five steps using the real packed geometry', async () => {
    const view = await loadFigure();
    expect(info.name).toBe('Classic Minifigure');
    expect(view.total).toBe(5);
    expect(view.numSteps).toBe(5);
    expect(view.pieces.map((p) => p.step)).toEqual([0, 1, 2, 3, 4]);
    expect(view.pieces.map((p) => p.obj.name)).toEqual([
      'parts/holobench-legs.dat', 'parts/holobench-torso.dat',
      'parts/holobench-right-arm.dat', 'parts/holobench-left-arm.dat', 'parts/3626bp01.dat',
    ]);
    expect(view.bounds().min.y).toBeCloseTo(0);
    for (const p of view.pieces) {
      expect(new THREE.Box3().setFromObject(p.obj).isEmpty()).toBe(false);
      expect(Number.isFinite(p.center.y)).toBe(true);
    }
  });

  it('builds, undoes and redoes all five pieces through the existing set controls', async () => {
    const view = await loadFigure();
    for (let i = 0; i < 5; i++) {
      expect(view.buildStep).toBe(i);
      expect(view.complete).toBe(false);
      view.placeNext();
    }
    expect(view.complete).toBe(true);
    expect(view.placed).toBe(5);
    for (let i = 0; i < 5; i++) expect(view.undoPiece()).toBe(true);
    expect(view.anchored).toBe(false);
    for (let i = 0; i < 5; i++) expect(view.redoPiece()).toBe(true);
    expect(view.complete).toBe(true);
    view.setMode('built');
    view.setStep(1);
    expect(view.pieces.map((p) => p.obj.visible)).toEqual([true, true, false, false, false]);
    view.setStep(4);
    expect(view.pieces.every((p) => p.obj.visible)).toBe(true);
  });
});
