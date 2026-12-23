/**
 * Per-scene parameters of the final image: colour grading (set by the map), focus while aiming (set by the game).
 * PostFx reads them every frame; plain numbers, no Babylon.
 */
export interface SceneLook {
  /** 1 = colours as rendered, 0 = greyscale. */
  saturation: number;
  /** S-curve strength (0 = none). */
  contrast: number;
  /** Added to the shadows / multiplied into the highlights (display space RGB). */
  shadowTint: readonly [number, number, number];
  highlightTint: readonly [number, number, number];
  vignette: number;
  /** Film grain amplitude (display space). */
  grain: number;
  /** 0 = hip, 1 = aiming: softens the edges of the view. */
  focus: number;
}

/** Neutral combat-camera grade: slightly desaturated, cool shadows, warm highlights. */
export const DEFAULT_LOOK: Readonly<SceneLook> = {
  saturation: 0.84,
  contrast: 0.14,
  shadowTint: [-0.002, 0.001, 0.005],
  highlightTint: [1.012, 1.0, 0.978],
  vignette: 0.2,
  grain: 0.014,
  focus: 0,
};

const looks = new WeakMap<object, SceneLook>();

/** Mutable look of a scene (created on first use). */
export function sceneLook(scene: object): SceneLook {
  let l = looks.get(scene);
  if (!l) {
    l = { ...DEFAULT_LOOK };
    looks.set(scene, l);
  }
  return l;
}
