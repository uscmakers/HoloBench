export interface DisplayPoint {
  x: number;
  y: number;
}

/** The projector reflects the entire rendered page, including text and cursors. */
export function isDisplayMirrored(): boolean {
  return document.body?.classList.contains('mirrored') ?? false;
}

/** Horizontal reflection is its own inverse: app -> viewport and viewport -> app. */
export function reflectPoint(point: DisplayPoint, mirrored: boolean): DisplayPoint {
  return { x: mirrored ? 1 - point.x : point.x, y: point.y };
}

/** Mouse events arrive in physical viewport coordinates; Three.js uses app coordinates. */
export function viewportToApp(point: DisplayPoint): DisplayPoint {
  return reflectPoint(point, isDisplayMirrored());
}

/** DOM hit testing expects physical viewport coordinates even when its content is transformed. */
export function elementAtAppPoint(point: DisplayPoint): Element | null {
  const viewport = reflectPoint(point, isDisplayMirrored());
  return document.elementFromPoint(viewport.x * innerWidth, viewport.y * innerHeight);
}
