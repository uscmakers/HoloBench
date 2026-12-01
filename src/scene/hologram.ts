import * as THREE from 'three';

/**
 * Hologram look: black background, self-lit bricks with bright outlines. A projector shows black
 * as no light, so only the bricks glow, which also reads better in a dark room.
 */
export const HOLO_BG = '#000000';
export const HOLO_ACCENT = '#4fd8ff';

/** How much of its own color a brick gives off, so it reads without relying on lights. */
const SELF_LIGHT = 0.4;
/** Extra glow in the outline tint, so black bricks still show a body, not just edges. */
const TINT_LIGHT = 0.1;

/** A light tint of `color` for outlines: bright enough to show on black, even for black bricks. */
export function outlineColor(color: THREE.ColorRepresentation): THREE.Color {
  const c = new THREE.Color(color);
  const hsl = c.getHSL({ h: 0, s: 0, l: 0 });
  return c.setHSL(hsl.h, Math.min(hsl.s, 0.85), Math.max(hsl.l, 0.8));
}

/** Makes a standard material glow faintly in its own color. Safe to call more than once. */
export function selfLight(m: THREE.Material) {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.emissive || s.userData.holo) return;
  s.userData.holo = true;
  s.emissive.copy(s.color).multiplyScalar(SELF_LIGHT).add(outlineColor(s.color).multiplyScalar(TINT_LIGHT));
}

/**
 * Applies the look to a loaded LDraw model: parts glow in their color and their edge lines, dark
 * grey in LDraw, take a light tint of the part's color.
 */
export function hologramize(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach(selfLight);
    const color = (materials[0] as THREE.MeshStandardMaterial).color;
    if (!color || !mesh.parent) return;
    // A part's edges are its mesh's siblings, drawn with the edge material of the part's color.
    for (const sibling of mesh.parent.children) {
      if (!(sibling as THREE.LineSegments).isLineSegments) continue;
      const line = sibling as THREE.LineSegments;
      for (const m of Array.isArray(line.material) ? line.material : [line.material]) {
        if (m.userData.holo) continue;
        m.userData.holo = true;
        const tint = outlineColor(color);
        const uniforms = (m as THREE.ShaderMaterial).uniforms;
        // Conditional edges are a shader material with a `diffuse` uniform.
        if (uniforms?.diffuse) uniforms.diffuse.value.copy(tint);
        else (m as THREE.LineBasicMaterial).color?.copy(tint);
      }
    }
  });
}
