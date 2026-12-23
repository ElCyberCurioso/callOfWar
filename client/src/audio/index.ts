export { AudioEngine } from './audioEngine';
export type {
  BusName,
  FootstepOptions,
  OcclusionProvider,
  Play2DOptions,
  Play3DOptions,
  ShotOptions,
  SoundEvent,
  SoundHandle,
  Volumes,
} from './audioEngine';
export { hasRoof, occlusionBetween, probeAcoustics } from './acoustics';
export type { Acoustics } from './acoustics';
export type { Gait } from './synth/gear';
export * from './soundKeys';
export { SPATIAL_PROFILES, loudnessAt, attenuation } from './spatial';
export { VoicePool, voiceScore, CATEGORY_PRIORITY } from './voicePool';
