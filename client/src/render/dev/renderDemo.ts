/**
 * Render dev page (client/dev/render.html): free-fly camera over a map with stats and test keys.
 * Side-effect free on import (the menu adapter globs render/**): call runRenderDemo(canvas).
 *
 *   ?map=<id>      foundry | skyline | whiteout | terminal09 | mirage | blackcurrent | range | sample
 *   ?preset=<p>    verylow | low | medium | high | ultra
 *   ?pos=x,y,z&yaw=deg&pitch=deg   initial camera
 */
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { MapDef } from '@zf/shared/types/map';
import { createGameEngine, type GameEngine } from '../../engine/gameEngine';
import { AssetManager, CLOTH_SCANS } from '../../engine/assets';
import { applyPreset, resolveGraphics, type GraphicsSettings, type NamedGraphicsPreset } from '../../engine/graphicsSettings';
import { buildMapVisual, mapScans, type MapVisual } from '../mapRenderer';
import { createSampleMap } from './sampleMap';
import { DemoExtras } from './demoExtras';

export const DEMO_MAP_IDS = ['foundry', 'skyline', 'whiteout', 'terminal09', 'mirage', 'blackcurrent', 'range', 'sample'];

async function loadMapDef(id: string): Promise<MapDef> {
  if (id !== 'sample') {
    try {
      const maps = await import('@zf/shared/maps/index');
      if ((maps.ALL_MAP_IDS as readonly string[]).includes(id) || id === maps.RANGE_MAP_ID) return await maps.loadMap(id);
      console.warn(`[demo] unknown map '${id}', using sample`);
    } catch (e) {
      console.warn(`[demo] map '${id}' failed to load, using sample`, e);
    }
  }
  return createSampleMap();
}

interface Controls {
  keys: Set<string>;
  yaw: number;
  pitch: number;
  dragging: boolean;
}

export async function runRenderDemo(canvas: HTMLCanvasElement): Promise<void> {
  const params = new URLSearchParams(location.search);
  const mapId = params.get('map') ?? 'foundry';
  const preset = (params.get('preset') ?? 'high') as NamedGraphicsPreset;
  let gfx: GraphicsSettings = resolveGraphics({ preset });
  const ge: GameEngine = await createGameEngine(canvas, gfx);
  const scene: Scene = ge.createScene();
  const assets = new AssetManager(scene, gfx);
  const cam = new FreeCamera('dev-cam', new Vector3(0, 6, -20), scene);
  cam.minZ = 0.05;
  cam.maxZ = Math.max(600, gfx.drawDistance);
  cam.fov = 1.15;
  cam.inputs.clear();
  ge.setScene(scene, cam);
  (window as unknown as Record<string, unknown>).zfDemo = { ge, scene, assets };

  let map = await loadMapDef(mapId);
  await assets.loadScans([...mapScans(map), ...CLOTH_SCANS]);
  let visual: MapVisual = buildMapVisual(scene, map, gfx, assets);
  const extras = new DemoExtras(scene, assets, gfx, cam);
  extras.setMap(map, visual);

  // camera start: spawn 0 or explicit
  const ctl: Controls = { keys: new Set(), yaw: 0, pitch: -0.12, dragging: false };
  const sp = map.spawns[0];
  if (sp) {
    cam.position.set(sp.pos.x, sp.pos.y + 1.62, sp.pos.z);
    ctl.yaw = sp.yaw;
  }
  const pos = params.get('pos');
  if (pos) {
    const [x, y, z] = pos.split(',').map(Number);
    if ([x, y, z].every((v) => Number.isFinite(v))) cam.position.set(x as number, y as number, z as number);
  }
  if (params.get('yaw')) ctl.yaw = (Number(params.get('yaw')) * Math.PI) / 180;
  if (params.get('pitch')) ctl.pitch = (Number(params.get('pitch')) * Math.PI) / 180;

  // --- UI
  const ui = document.getElementById('ui');
  const hud = document.getElementById('hud');
  const mini = document.getElementById('mini') as HTMLCanvasElement | null;
  const drawMini = (): void => {
    if (!mini) return;
    const src = visual.minimap.canvas;
    mini.width = src.width;
    mini.height = src.height;
    mini.getContext('2d')?.drawImage(src, 0, 0);
  };
  drawMini();
  if (ui) {
    const mapSel = document.createElement('select');
    for (const id of DEMO_MAP_IDS) mapSel.add(new Option(id, id, id === mapId, id === mapId));
    mapSel.onchange = () => {
      params.set('map', mapSel.value);
      location.search = params.toString();
    };
    const preSel = document.createElement('select');
    for (const p of ['verylow', 'low', 'medium', 'high', 'ultra']) preSel.add(new Option(p, p, p === preset, p === preset));
    preSel.onchange = () => {
      gfx = applyPreset(gfx, preSel.value as NamedGraphicsPreset);
      ge.setGraphics(gfx);
      assets.setGraphics(gfx);
      visual.setGraphics(gfx);
      extras.setGraphics(gfx);
      params.set('preset', preSel.value);
      history.replaceState(null, '', `?${params.toString()}`);
    };
    ui.append('map ', mapSel, ' gfx ', preSel);
  }

  // --- input
  canvas.addEventListener('pointerdown', (e) => {
    ctl.dragging = true;
    canvas.setPointerCapture(e.pointerId);
    canvas.focus();
  });
  canvas.addEventListener('pointerup', (e) => {
    ctl.dragging = false;
    canvas.releasePointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!ctl.dragging) return;
    ctl.yaw += e.movementX * 0.004;
    ctl.pitch = Math.max(-1.5, Math.min(1.5, ctl.pitch - e.movementY * 0.004));
  });
  window.addEventListener('keydown', (e) => {
    ctl.keys.add(e.code);
    if (!e.repeat) extras.onKey(e.code);
    if (e.code === 'KeyV') visual.setWeatherEnabled((extras.weatherOn = !extras.weatherOn));
    if (e.code === 'KeyB') {
      gfx = resolveGraphics({ ...gfx, bloom: !gfx.bloom });
      ge.setGraphics(gfx);
      visual.setGraphics(gfx);
      extras.setGraphics(gfx);
    }
  });
  window.addEventListener('keyup', (e) => ctl.keys.delete(e.code));
  window.addEventListener('blur', () => ctl.keys.clear());

  // --- frame
  let hudAt = 0;
  ge.setFrameCallback((dtMs) => {
    const dt = dtMs / 1000;
    const k = ctl.keys;
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 22 : 6) * dt;
    const fx = Math.sin(ctl.yaw) * Math.cos(ctl.pitch);
    const fy = Math.sin(ctl.pitch);
    const fz = Math.cos(ctl.yaw) * Math.cos(ctl.pitch);
    const rx = Math.cos(ctl.yaw);
    const rz = -Math.sin(ctl.yaw);
    let mx = 0,
      my = 0,
      mz = 0;
    if (k.has('KeyW')) {
      mx += fx;
      my += fy;
      mz += fz;
    }
    if (k.has('KeyS')) {
      mx -= fx;
      my -= fy;
      mz -= fz;
    }
    if (k.has('KeyD')) {
      mx += rx;
      mz += rz;
    }
    if (k.has('KeyA')) {
      mx -= rx;
      mz -= rz;
    }
    if (k.has('KeyE') || k.has('Space')) my += 1;
    if (k.has('KeyQ') || k.has('ControlLeft')) my -= 1;
    cam.position.x += mx * speed;
    cam.position.y += my * speed;
    cam.position.z += mz * speed;
    cam.rotation.y = ctl.yaw;
    cam.rotation.x = -ctl.pitch;
    cam.rotation.z = 0;
    visual.update(dtMs, cam.position);
    extras.update(dtMs);
    const now = performance.now();
    if (hud && now - hudAt > 250) {
      hudAt = now;
      const s = ge.getStats();
      hud.textContent =
        `${map.name} (${map.id})  preset ${gfx.preset}  ${ge.backend}\n` +
        `fps ${s.fps.toFixed(0)}  frame ${s.frameMs.toFixed(1)} ms  cpu ${s.cpuMs.toFixed(1)} ms\n` +
        `draw calls ${s.drawCalls}  active meshes ${s.activeMeshes}  particles ${extras.particleCount()}\n` +
        `static meshes ${visual.stats.staticMeshes}  materials ${visual.stats.materials}  boxes ${visual.stats.boxes}  props ${visual.stats.props}\n` +
        `map lights ${visual.stats.mapLights}${visual.stats.clustered ? ' (clustered)' : ''}  tex ${(s.textureMemoryMB ?? 0).toFixed(0)} MB\n` +
        `cam ${cam.position.x.toFixed(1)}, ${cam.position.y.toFixed(1)}, ${cam.position.z.toFixed(1)}  yaw ${((ctl.yaw * 180) / Math.PI).toFixed(0)}°` +
        extras.statusLine();
      (window as unknown as Record<string, unknown>).zfStats = s;
    }
  });
  ge.start();
  void map;
  void loadMapDef;
  // camera setter for automated screenshots: zfCam(x, y, z, yawDeg, pitchDeg)
  (window as unknown as Record<string, unknown>).zfCam = (x: number, y: number, z: number, yawDeg: number, pitchDeg: number) => {
    cam.position.set(x, y, z);
    ctl.yaw = (yawDeg * Math.PI) / 180;
    ctl.pitch = (pitchDeg * Math.PI) / 180;
  };
  (window as unknown as Record<string, unknown>).zfKey = (code: string) => extras.onKey(code);
  (window as unknown as Record<string, unknown>).zfExtras = extras;
  (window as unknown as Record<string, unknown>).zfMapStats = () => ({ ...visual.stats, id: map.id, bounds: map.bounds, spawns: map.spawns.slice(0, 1) });
  // map hot switch (used by tests via window.zfDemo.loadMap)
  (window as unknown as Record<string, unknown>).zfLoadMap = async (id: string) => {
    visual.dispose();
    map = await loadMapDef(id);
    visual = buildMapVisual(scene, map, gfx, assets);
    extras.setMap(map, visual);
    drawMini();
  };
}
