/**
 * Sistema de coordenadas (compartido por simulación y render Babylon, mano izquierda):
 *  - +X = este/derecha, +Y = arriba, +Z = norte/adelante. Unidades en metros.
 *  - yaw (rad): rotación sobre Y. yaw=0 mira a +Z; yaw positivo gira hacia +X.
 *    forward = (sin(yaw), 0, cos(yaw)); right = (cos(yaw), 0, -sin(yaw)).
 *  - pitch (rad): positivo = mirar ARRIBA, limitado a ±(89°).
 *    dir = (sin(yaw)cos(pitch), sin(pitch), cos(yaw)cos(pitch)).
 *    En Babylon: camera.rotation.y = yaw, camera.rotation.x = -pitch.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  min: Vec3;
  max: Vec3;
}

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
