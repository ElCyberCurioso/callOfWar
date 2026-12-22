import { describe, expect, it } from 'vitest';
import { EYE_HEIGHT_CROUCH, EYE_HEIGHT_PRONE, EYE_HEIGHT_STAND } from '../constants/index';
import { HITBOX_CROUCH, HITBOX_PRONE, HITBOX_STAND, hitboxCenterWorld, raycastPlayer, selectHitboxLayout } from './hitbox';
import type { HitPose } from './hitbox';

const standing: HitPose = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, stance: 0, height: 1.8 };
const crouched: HitPose = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, stance: 1, height: 1.2 };
const prone: HitPose = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, stance: 2, height: 0.6 };

const fwd = { x: 0, y: 0, z: 1 };

describe('hitboxes', () => {
  it('head boxes contain the eye height of each stance', () => {
    const headOf = (l: typeof HITBOX_STAND) => l.boxes.find((b) => b.zone === 'head')!;
    expect(headOf(HITBOX_STAND).min.y).toBeLessThan(EYE_HEIGHT_STAND);
    expect(headOf(HITBOX_STAND).max.y).toBeGreaterThan(EYE_HEIGHT_STAND);
    expect(headOf(HITBOX_CROUCH).min.y).toBeLessThan(EYE_HEIGHT_CROUCH);
    expect(headOf(HITBOX_CROUCH).max.y).toBeGreaterThan(EYE_HEIGHT_CROUCH);
    expect(headOf(HITBOX_PRONE).min.y).toBeLessThan(EYE_HEIGHT_PRONE);
    expect(headOf(HITBOX_PRONE).max.y).toBeGreaterThan(EYE_HEIGHT_PRONE);
  });

  it('standing: head, chest, stomach, legs', () => {
    expect(raycastPlayer({ x: 0, y: 1.65, z: -10 }, fwd, 100, standing)!.zone).toBe('head');
    expect(raycastPlayer({ x: 0, y: 1.3, z: -10 }, fwd, 100, standing)!.zone).toBe('chest');
    expect(raycastPlayer({ x: 0, y: 0.95, z: -10 }, fwd, 100, standing)!.zone).toBe('stomach');
    const legs = raycastPlayer({ x: 0.1, y: 0.4, z: -10 }, fwd, 100, standing)!;
    expect(legs.zone).toBe('limb');
    expect(legs.dist).toBeCloseTo(10 - 0.13, 9);
    expect(legs.point.z).toBeCloseTo(-0.13, 9);
    expect(raycastPlayer({ x: 0, y: 2.0, z: -10 }, fwd, 100, standing)).toBeNull();
    expect(raycastPlayer({ x: 1, y: 1.3, z: -10 }, fwd, 100, standing)).toBeNull();
    expect(raycastPlayer({ x: 0, y: 1.3, z: -10 }, fwd, 5, standing)).toBeNull(); // fuera de alcance
  });

  it('crouched head is lower', () => {
    expect(raycastPlayer({ x: 0, y: 1.65, z: -10 }, fwd, 100, crouched)).toBeNull();
    expect(raycastPlayer({ x: 0, y: 1.05, z: -10 }, fwd, 100, crouched)!.zone).toBe('head');
    const standHead = hitboxCenterWorld(standing, 'head');
    const crouchHead = hitboxCenterWorld(crouched, 'head');
    expect(crouchHead.y).toBeLessThan(standHead.y - 0.4);
  });

  it('works rotated (yaw = +90°, facing +X)', () => {
    const pose: HitPose = { pos: { x: 5, y: 2, z: 3 }, yaw: Math.PI / 2, stance: 0, height: 1.8 };
    // Desde delante (+X) hacia -X a la altura de la cabeza.
    const h = raycastPlayer({ x: 15, y: 3.65, z: 3 }, { x: -1, y: 0, z: 0 }, 100, pose)!;
    expect(h.zone).toBe('head');
    expect(h.point.x).toBeCloseTo(5.15, 9); // cara delantera de la cabeza (local z = 0.15)
    // Brazo derecho: con yaw 90° la derecha local (+X) apunta a -Z.
    const arm = raycastPlayer({ x: 5, y: 3.2, z: -10 }, { x: 0, y: 0, z: 1 }, 100, pose)!;
    expect(arm.part).toBe('armR');
    expect(arm.zone).toBe('limb');
  });

  it('prone body lies along -forward; legs are hit from above behind the player', () => {
    expect(selectHitboxLayout(prone).name).toBe('prone');
    const down = { x: 0, y: -1, z: 0 };
    expect(raycastPlayer({ x: 0.1, y: 5, z: -1.3 }, down, 100, prone)!.zone).toBe('limb');
    expect(raycastPlayer({ x: 0, y: 5, z: -0.3 }, down, 100, prone)!.zone).toBe('chest');
    expect(raycastPlayer({ x: 0, y: 5, z: 0.1 }, down, 100, prone)!.zone).toBe('head');
    // Rotado 180°: las piernas quedan en +Z.
    const rot: HitPose = { ...prone, yaw: Math.PI };
    expect(raycastPlayer({ x: -0.1, y: 5, z: 1.3 }, down, 100, rot)!.zone).toBe('limb');
    expect(raycastPlayer({ x: 0.1, y: 5, z: -1.3 }, down, 100, rot)).toBeNull();
    // Un disparo horizontal a 1 m de altura pasa por encima.
    expect(raycastPlayer({ x: 0, y: 1, z: -10 }, fwd, 100, prone)).toBeNull();
  });

  it('transitional heights pick the matching layout', () => {
    expect(selectHitboxLayout({ ...standing, stance: 1, height: 1.6 }).name).toBe('stand');
    expect(selectHitboxLayout({ ...standing, stance: 2, height: 1.0 }).name).toBe('crouch');
    expect(selectHitboxLayout({ ...standing, stance: 2, height: 0.8 }).name).toBe('prone');
  });
});
