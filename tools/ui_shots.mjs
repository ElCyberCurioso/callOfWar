/**
 * Fotos del juego para los menús: mapas y operadores, al doble de tamaño. Después: PNG=<carpeta> bash tools/blender/ui_img.sh capturas
 *
 *   npx vite client --config client/vite.config.ts --port 5201 --strictPort --host 127.0.0.1
 *   node tools/ui_shots.mjs <carpeta> [maps|operators] [id,id…]          URL=http://127.0.0.1:5201
 *
 * PRUEBA=encuadres.json ({ "foundry": [{ pos, yaw, pitch, zoom, avatars }, …] }) guarda variantes en <carpeta>/prueba para elegir.
 */
import { mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const [out, what = '', ids = ''] = process.argv.slice(2);
if (!out) throw new Error('Falta la carpeta de salida');
const URL_ = process.env.URL ?? 'http://127.0.0.1:5201';
/** Carpeta de shared/src tal como la sirve Vite. */
const SHARED = fileURLToPath(new URL('../shared/src', import.meta.url)).replaceAll('\\', '/');
const only = ids ? ids.split(',') : null;

/** Encuadre de cada mapa: cámara en metros, giros en grados, `zoom` < 1 cierra el plano, soldados [x, y, z, giro en radianes]. */
const FAR = [0, -50, 0, 0]; // cada puesto de la lista lleva un operador distinto: así se salta
const MAPS = {
  foundry: { pos: [-0.6, 2, -11.6], yaw: 2, pitch: 2, zoom: 0.9, avatars: [[-3, 0, -6.8, -0.7], [2.0, 0, -7.6, 0.2]] },
  skyline: { pos: [13, 6.8, -13], yaw: -42, pitch: -21, zoom: 0.76, avatars: [[7, 0, -7, -0.7], [3, 0, -3, -0.6]] },
  whiteout: { pos: [7.6, 1.7, -15.2], yaw: -25, pitch: 7, zoom: 0.9, avatars: [FAR, [5, 0, -9.6, -0.5], FAR, FAR, [7, 0, -11.9, -0.45], [2.2, 0, -11.4, -0.2]] },
  terminal09: { pos: [-18, 5.6, 0], yaw: 90, pitch: -12, zoom: 0.85, avatars: [[-11.6, 1.1, 2.3, 1.7], [-11.9, 1.1, -2, 1.5], [3, 1.1, -1.5, -1.6]] },
  mirage: { pos: [-31, 5.5, -30], yaw: 44, pitch: -5, zoom: 0.8, avatars: [FAR, FAR, [-24.4, 0, -21.4, 0.9], FAR, [-19.5, 0, -21.5, 0.6]] },
  blackcurrent: { pos: [-18.6, 2.1, -22.4], yaw: 38, pitch: 9, zoom: 0.85, avatars: [FAR, [-15.4, 0, -19.2, 0.6], FAR, FAR, FAR, FAR, [-13.2, 0, -14.8, 0.4]] },
  range: { pos: [-2.4, 1.85, -7.4], yaw: 14, pitch: -3, zoom: 0.8, avatars: [FAR, FAR, FAR, FAR, [-0.4, 0, -4, 0.05]] },
};
const OPERATORS = ['tactical_black', 'urban', 'desert', 'arctic', 'forest', 'industrial', 'tech', 'elite'];
/** Arma que enseña cada operador. */
const GUNS = { tactical_black: 'ax14', urban: 'vx9', desert: 'halcyon_g3', arctic: 'atlas_r', forest: 'corvus_c5', industrial: 'phantom_12', tech: 'kestrel_v', elite: 'vectoris' };

/** El Chromium de Playwright que haya instalado, aunque no sea el de esta versión del paquete. */
function browserPath() {
  if (existsSync(chromium.executablePath())) return undefined;
  const root = `${process.env.LOCALAPPDATA ?? ''}/ms-playwright`;
  const dir = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1);
  return `${root}/${dir}/chrome-win64/chrome.exe`;
}

const browser = await chromium.launch({ executablePath: browserPath(), args: ['--headless=new', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });

async function open(width, height) {
  const p = await browser.newPage({ viewport: { width, height } });
  p.on('pageerror', (e) => console.log('ERROR', e.message));
  await p.goto(`${URL_}/dev/check.html?idle=1`);
  await p.waitForFunction(() => window.zfCheck, null, { timeout: 60000 });
  return p;
}

/** Los muñecos del campo de tiro los pone la partida, no el mapa. */
async function targets() {
  const { TargetVisuals } = await import('/src/range/targetVisuals.ts');
  const { TargetField } = await import('/src/range/targets.ts');
  const { RANGE_TARGETS } = await import('/@fs/' + window.zfShared + '/maps/range.ts');
  const { scene, assets } = window.zfCheck.current;
  if (scene.metadata?.zfTargets) return;
  const v = new TargetVisuals(scene, assets, new TargetField(RANGE_TARGETS).targets);
  scene.metadata = { ...scene.metadata, zfTargets: true };
  scene.onBeforeRenderObservable.add(() => v.update(16));
}

async function maps() {
  const list = process.env.PRUEBA ? JSON.parse(readFileSync(process.env.PRUEBA, 'utf8')) : Object.fromEntries(Object.entries(MAPS).map(([k, v]) => [k, [v]]));
  const dir = `${out}/${process.env.PRUEBA ? 'prueba' : 'maps'}`;
  mkdirSync(dir, { recursive: true });
  const p = await open(1920, 1080);
  for (const [map, views] of Object.entries(list)) {
    if (only && !only.includes(map)) continue;
    for (const [i, v] of views.entries()) {
      const spec = { map, weapon: null, preset: 'ultra', weather: true, shared: SHARED, ...v };
      // si alguien toca el código mientras tanto, el servidor recarga la página: se repite
      for (let n = 0; n < 4; n++) {
        try {
          await p.waitForFunction(() => window.zfCheck, null, { timeout: 60000 });
          await p.evaluate((o) => { window.zfShot = 1; window.zfShared = o.shared; return window.zfCheck.view(o); }, spec);
          if (map === 'range') await p.evaluate(targets);
          await p.waitForTimeout(v.wait ?? 2500); // la exposición se adapta y el tiempo (nieve, brasas) llena el aire
          await p.screenshot({ path: `${dir}/${map}${process.env.PRUEBA ? `_${i}` : ''}.png` });
          if (await p.evaluate(() => window.zfShot && !!window.zfCheck.current?.visual)) break;
        } catch (e) {
          console.log('otra vez', map, i, String(e.message).slice(0, 80));
        }
      }
      console.log(map, i);
    }
  }
  await p.close();
}

async function operators() {
  mkdirSync(`${out}/operators`, { recursive: true });
  const p = await open(768, 1024);
  await p.evaluate(async () => {
    const { MenuScene } = await import('/src/render/menuScene.ts');
    const { resolveGraphics } = await import('/src/engine/graphicsSettings.ts');
    const ge = window.zfCheck.ge;
    ge.setGraphics({ ...resolveGraphics({ preset: 'ultra' }), dynamicResolution: false });
    const m = new MenuScene(ge);
    await m.ready;
    // retrato de tres cuartos, centrado
    const own = m.update.bind(m);
    m.update = (dt) => {
      own(dt);
      const c = m.camera;
      c.fov = 0.5;
      c.position.set(0.62, 1.5, 2.95);
      c.setTarget(c.position.clone().set(-0.02, 1.16, 0));
    };
    ge.start();
    window.zfMenu = m;
  });
  for (const id of OPERATORS) {
    if (only && !only.includes(id)) continue;
    await p.evaluate(({ id, gun }) => {
      const m = window.zfMenu;
      m.setOperator({ operator: id, uniformColor: null, helmet: null, mask: null, gloves: 'standard', vestColor: null, accentColor: null, emblem: 'emblem_chevron', card: 'card_default' });
      m.setWeapon({ weaponId: gun, attachments: [], camo: null });
      m.nextInspect = 1e9;
    }, { id, gun: GUNS[id] });
    await p.waitForTimeout(3500);
    await p.screenshot({ path: `${out}/operators/${id}.png` });
    console.log(id);
  }
  await p.close();
}

if (what !== 'operators') await maps();
if (what !== 'maps') await operators();
await browser.close();
