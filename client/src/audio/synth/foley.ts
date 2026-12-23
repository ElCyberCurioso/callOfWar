/** Foley de armas: recarga, cerrojo, cambio de arma, inspección, melé. */
import { type F32, addClick, addNoise, addPartials, addTone, alloc, fadeEdges, hashSeed, makeRng, normalize, softClip } from './dsp';

export type FoleyPart =
  | 'mag_out'
  | 'mag_in'
  | 'bolt_pull'
  | 'bolt_release'
  | 'shell_insert'
  | 'chamber'
  | 'dry_fire'
  | 'weapon_switch'
  | 'inspect_cloth'
  | 'inspect_metal'
  | 'melee_swoosh'
  | 'melee_hit';

export function synthFoley(sr: number, part: FoleyPart, seed = 0): F32 {
  const rng = makeRng(hashSeed('foley', part, seed));
  let buf: F32;
  /** Cargador o pieza de polímero: clic seco, cuerpo hueco corto y sin campaneo. */
  const polymer = (t: number, g: number, f = 1250): void => {
    addClick(buf, sr, rng, t, g * 0.8, 2600, 1.5);
    addNoise(buf, sr, rng, { start: t, dur: 0.04, decay: 0.007, bp: f * (0.9 + rng() * 0.2), bpQ: 1.7, gain: g });
    addTone(buf, sr, { start: t, dur: 0.04, f0: f * 0.42, f1: f * 0.3, gain: g * 0.4, decay: 0.009 });
  };
  /** Acero contra acero: ataque muy brillante y armónicos cortos. */
  const steel = (t: number, g: number, f = 2100): void => {
    addClick(buf, sr, rng, t, g, 3200, 1.2);
    addPartials(buf, sr, t, f * (0.94 + rng() * 0.12), [1, 1.73, 2.61, 3.9], 0.02, g * 0.4, 0.12);
    addNoise(buf, sr, rng, { start: t, dur: 0.025, decay: 0.005, hp: 2500, gain: g * 0.5 });
  };
  switch (part) {
    case 'mag_out': {
      buf = alloc(sr, 0.3);
      addClick(buf, sr, rng, 0, 0.7, 1200, 3);
      addNoise(buf, sr, rng, { start: 0.005, dur: 0.12, decay: 0.03, bp: 1800, bpQ: 1.0, gain: 0.5 });
      addNoise(buf, sr, rng, { start: 0.04, dur: 0.14, decay: 0.05, bp: 900, bpQ: 0.8, sweepTo: 600, gain: 0.35 }); // roce al salir
      addTone(buf, sr, { start: 0.06, dur: 0.08, f0: 140, f1: 100, gain: 0.3, decay: 0.03 });
      addPartials(buf, sr, 0.0, 1400, [1, 2.4], 0.025, 0.2, 0.1);
      steel(0, 0.35, 2600); // retén
      for (let i = 0; i < 3; i++) polymer(0.045 + i * 0.03 + rng() * 0.012, 0.28 - i * 0.05); // labios del cargador en el brocal
      break;
    }
    case 'mag_in': {
      buf = alloc(sr, 0.32);
      addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.05, bp: 1000, bpQ: 0.8, sweepTo: 1600, gain: 0.35, attack: 0.03 });
      addClick(buf, sr, rng, 0.1, 0.9, 900, 4);
      addTone(buf, sr, { start: 0.1, dur: 0.1, f0: 170, f1: 90, gain: 0.7, decay: 0.035 });
      addPartials(buf, sr, 0.1, 1100, [1, 2.2, 3.4], 0.03, 0.3, 0.12);
      addClick(buf, sr, rng, 0.17, 0.4, 2000, 2);
      polymer(0.02 + rng() * 0.02, 0.35);
      polymer(0.1, 0.8, 1000);
      steel(0.112, 0.5, 2300); // el retén encaja
      break;
    }
    case 'bolt_pull': {
      buf = alloc(sr, 0.34);
      addNoise(buf, sr, rng, { start: 0, dur: 0.22, decay: 0.12, bp: 2200, bpQ: 1.8, sweepTo: 3000, gain: 0.45, attack: 0.02 });
      addClick(buf, sr, rng, 0.0, 0.5, 1500, 3);
      addClick(buf, sr, rng, 0.2, 0.9, 1100, 4);
      addTone(buf, sr, { start: 0.2, dur: 0.08, f0: 200, f1: 110, gain: 0.5, decay: 0.03 });
      addPartials(buf, sr, 0.2, 1600, [1, 2.5], 0.03, 0.25, 0.1);
      steel(0.2, 0.5);
      break;
    }
    case 'bolt_release': {
      buf = alloc(sr, 0.3);
      addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.05, bp: 2600, bpQ: 1.8, sweepTo: 1800, gain: 0.4, attack: 0.01 });
      addClick(buf, sr, rng, 0.1, 1.0, 800, 4);
      addTone(buf, sr, { start: 0.1, dur: 0.12, f0: 150, f1: 80, gain: 0.9, decay: 0.04 });
      addPartials(buf, sr, 0.1, 900, [1, 2.3, 3.9], 0.045, 0.4, 0.2);
      steel(0.1, 0.7);
      break;
    }
    case 'shell_insert': {
      buf = alloc(sr, 0.22);
      addClick(buf, sr, rng, 0, 0.7, 1500, 3);
      addNoise(buf, sr, rng, { start: 0, dur: 0.06, decay: 0.015, bp: 2500, bpQ: 1.5, gain: 0.4 });
      addPartials(buf, sr, 0.0, 1900, [1, 1.9, 3.0], 0.035, 0.3, 0.15);
      addTone(buf, sr, { start: 0.02, dur: 0.08, f0: 230, f1: 130, gain: 0.45, decay: 0.03 });
      break;
    }
    case 'chamber': {
      buf = alloc(sr, 0.28);
      addNoise(buf, sr, rng, { start: 0, dur: 0.08, decay: 0.04, bp: 2400, bpQ: 1.2, sweepTo: 3200, gain: 0.35 });
      addClick(buf, sr, rng, 0.07, 1.0, 1000, 4);
      addTone(buf, sr, { start: 0.07, dur: 0.1, f0: 180, f1: 90, gain: 0.75, decay: 0.035 });
      addPartials(buf, sr, 0.07, 1250, [1, 2.4, 3.7], 0.04, 0.35, 0.15);
      addClick(buf, sr, rng, 0.17, 0.5, 1800, 2);
      steel(0.07, 0.6, 1900);
      steel(0.165, 0.35, 2700);
      break;
    }
    case 'dry_fire': {
      buf = alloc(sr, 0.12);
      addClick(buf, sr, rng, 0, 1.0, 2200, 2);
      addTone(buf, sr, { start: 0, dur: 0.05, f0: 2500, gain: 0.25, decay: 0.01 });
      addTone(buf, sr, { start: 0, dur: 0.06, f0: 300, f1: 200, gain: 0.35, decay: 0.015 });
      break;
    }
    case 'weapon_switch': {
      buf = alloc(sr, 0.3);
      addNoise(buf, sr, rng, { start: 0, dur: 0.18, decay: 0.06, bp: 1400, bpQ: 0.6, sweepTo: 2200, gain: 0.45, attack: 0.03 }); // tela
      for (let i = 0; i < 4; i++) addClick(buf, sr, rng, 0.04 + i * 0.045 + rng() * 0.02, 0.35 + rng() * 0.3, 1400 + rng() * 1500, 3);
      addPartials(buf, sr, 0.1, 1300, [1, 2.6], 0.03, 0.2, 0.12);
      addTone(buf, sr, { start: 0.15, dur: 0.1, f0: 140, f1: 85, gain: 0.5, decay: 0.035 });
      break;
    }
    case 'inspect_cloth': {
      buf = alloc(sr, 0.7);
      addNoise(buf, sr, rng, { start: 0, dur: 0.35, decay: 0.15, bp: 1500, bpQ: 0.5, sweepTo: 800, gain: 0.5, attack: 0.08 });
      addNoise(buf, sr, rng, { start: 0.3, dur: 0.35, decay: 0.12, bp: 1000, bpQ: 0.5, sweepTo: 1900, gain: 0.45, attack: 0.07 });
      addNoise(buf, sr, rng, { start: 0.0, dur: 0.6, decay: 0.3, hp: 3500, gain: 0.07, attack: 0.1 });
      break;
    }
    case 'inspect_metal': {
      buf = alloc(sr, 0.6);
      for (let i = 0; i < 5; i++) {
        const t = i * 0.1 + rng() * 0.04;
        addClick(buf, sr, rng, t, 0.5 + rng() * 0.4, 1200 + rng() * 1600, 3);
        addPartials(buf, sr, t, 900 + rng() * 800, [1, 2.76, 5.4], 0.03, 0.2, 0.12);
      }
      addNoise(buf, sr, rng, { start: 0, dur: 0.4, decay: 0.2, bp: 1800, bpQ: 1.5, gain: 0.15, attack: 0.05 });
      break;
    }
    case 'melee_swoosh': {
      buf = alloc(sr, 0.32);
      addNoise(buf, sr, rng, { start: 0, dur: 0.28, decay: 0.09, bp: 700, bpQ: 0.9, sweepTo: 3200, gain: 0.8, attack: 0.05 });
      addNoise(buf, sr, rng, { start: 0.05, dur: 0.2, decay: 0.07, hp: 3500, gain: 0.15, attack: 0.04 });
      break;
    }
    case 'melee_hit': {
      buf = alloc(sr, 0.3);
      addClick(buf, sr, rng, 0, 0.8, 1500, 3);
      addTone(buf, sr, { start: 0, dur: 0.2, f0: 170, f1: 60, gain: 1.0, decay: 0.06 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.1, decay: 0.025, lp: 1500, hp: 100, gain: 0.7 });
      addPartials(buf, sr, 0, 800, [1, 2.4], 0.03, 0.15, 0.1);
      softClip(buf, 1.4);
      break;
    }
  }
  fadeEdges(buf, sr, 0.3, 12);
  normalize(buf, 0.85);
  return buf;
}
