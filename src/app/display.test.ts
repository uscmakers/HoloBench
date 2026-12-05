import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { elementAtAppPoint, reflectPoint } from './display';
import { MouseInput } from '../input/mouse';
import { BuildView } from '../scene/view';

function setupDisplay(mirrored: boolean) {
  const button = {} as Element;
  const hit = vi.fn(() => button);
  vi.stubGlobal('innerWidth', 1000);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 800 });
  vi.stubGlobal('document', {
    body: { classList: { contains: () => mirrored } },
    elementFromPoint: hit,
  });
  const target = new EventTarget();
  const mouse = new MouseInput(target as unknown as Window);
  const move = (x: number, y: number) => {
    const event = new Event('pointermove');
    Object.assign(event, { clientX: x, clientY: y });
    target.dispatchEvent(event);
  };
  return { button, hit, mouse, move };
}

afterEach(() => vi.unstubAllGlobals());

describe.each([true, false])('display mirroring enabled: %s', (mirrored) => {
  it('hits the visible button after mouse coordinates are converted to app coordinates', () => {
    const { button, hit, mouse, move } = setupDisplay(mirrored);
    move(100, 200);
    const cursor = mouse.frame().cursor!;
    expect(cursor.x).toBeCloseTo(mirrored ? 0.9 : 0.1);
    expect(elementAtAppPoint(cursor)).toBe(button);
    expect(hit).toHaveBeenLastCalledWith(expect.closeTo(100, 8), 200);
  });

  it('selects the same 3D position that is visibly under the pointer', () => {
    const { mouse, move } = setupDisplay(mirrored);
    const camera = new THREE.PerspectiveCamera(40, 1000 / 800, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const point = new THREE.Vector3(-1, 0.5, 0);
    const projected = point.clone().project(camera);
    const app = { x: (projected.x + 1) / 2, y: (1 - projected.y) / 2 };
    const screen = reflectPoint(app, mirrored);
    move(screen.x * 1000, screen.y * 800);
    // Use the real rayAt method without creating a WebGL renderer.
    const view = Object.assign(Object.create(BuildView.prototype), {
      camera, raycaster: new THREE.Raycaster(),
    }) as BuildView;
    const ray = view.rayAt(mouse.frame().cursor!);
    const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
    expect(hit!.distanceTo(point)).toBeLessThan(1e-8);
  });
});
