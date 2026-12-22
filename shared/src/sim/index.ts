/**
 * Núcleo de simulación determinista de ZERO FRONT (compartido por servidor, cliente y bots).
 * Ver README.md en este directorio para la referencia de la API.
 *
 * Los helpers vectoriales se exportan como espacio de nombres `vec` (nombres genéricos como add/len/copy)
 * más unos pocos con nombre propio.
 */
export * as vec from './vec';
export {
  DEG2RAD,
  RAD2DEG,
  dirFromYawPitch,
  forwardFromYaw,
  rightFromYaw,
  yawFromDir,
  pitchFromDir,
  wrapAngle,
  angleDiff,
  lerpAngle,
} from './vec';
export * from './rng';
export * from './input';
export * from './collision';
export * from './movement';
export * from './hitbox';
export * from './weapon';
export * from './ballistics';
export * from './projectile';
export * from './lagcomp';
