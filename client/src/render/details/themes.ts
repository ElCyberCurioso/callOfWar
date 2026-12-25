/** What each map gets. Unknown ids get the neutral dressing. */
import type { DebrisKind, PlantMix } from './placement';

export interface Plume {
  /** Where the column starts (beyond the bounds), and its height and width. */
  x: number;
  y: number;
  z: number;
  height: number;
  width: number;
}

export interface DetailTheme {
  debris: Partial<Record<DebrisKind, number>>;
  clusters: number;
  /** Heaps of rubble against the walls. */
  piles: number;
  plants: PlantMix | null;
  /** Multiplier of the plant colours. */
  plantTint: string;
  /** Floating motes: opacity outdoors and indoors. */
  motes: [number, number];
  smoke: Plume[];
  /** Low banks of mist beyond the bounds. */
  haze: number;
  /** Wisps over roof vents. */
  steam: boolean;
}

const BASE: DetailTheme = {
  debris: { rock: 5, paper: 1, can: 1 },
  clusters: 60,
  piles: 0,
  plants: null,
  plantTint: '#ffffff',
  motes: [0.2, 0.3],
  smoke: [],
  haze: 0,
  steam: false,
};

/** Species of the plant atlas. */
const GRASS = 0;
const WEED = 1;
const SHRUB = 2;
const STALKS = 3;

const THEMES: Record<string, Partial<DetailTheme>> = {
  foundry: {
    debris: { rock: 5, brick: 3, plank: 1.2, can: 1, cable: 0.4, scrap: 3, paper: 0.8 },
    clusters: 120,
    piles: 9,
    plants: { species: [GRASS, GRASS, WEED, STALKS], wall: 60, open: 35, on: ['asphalt', 'concrete'], height: [0.1, 0.34] },
    plantTint: '#c9b489',
    motes: [0.22, 0.4],
    smoke: [
      { x: -46, y: 3, z: 12, height: 34, width: 9 },
      { x: 42, y: 2, z: -34, height: 30, width: 8 },
      { x: 14, y: 4, z: 48, height: 36, width: 10 },
    ],
    steam: true,
  },
  mirage: {
    debris: { rock: 7, brick: 1.5, plank: 1.2, can: 0.8, scrap: 1.2 },
    clusters: 130,
    piles: 14,
    plants: { species: [GRASS, SHRUB, SHRUB, STALKS], wall: 100, open: 150, on: ['sand', 'dirt'], height: [0.12, 0.45] },
    plantTint: '#d8bf8c',
    motes: [0.28, 0.35],
    smoke: [
      { x: -58, y: 0, z: -30, height: 36, width: 8 },
      { x: 64, y: 0, z: 34, height: 30, width: 7 },
    ],
  },
  whiteout: {
    debris: { rock: 3, plank: 1.5, cable: 0.6, scrap: 2, paper: 0.4 },
    clusters: 70,
    plants: { species: [GRASS, GRASS, STALKS], wall: 60, open: 90, on: ['snow'], height: [0.08, 0.24] },
    plantTint: '#b9b7a4',
    motes: [0, 0.3],
    haze: 14,
  },
  terminal09: {
    debris: { paper: 4, can: 2, rock: 2, cable: 0.7, scrap: 0.6 },
    clusters: 85,
    plants: { species: [GRASS, WEED], wall: 8, open: 30, on: ['dirt'], height: [0.05, 0.16] },
    plantTint: '#8f9a80',
    motes: [0.25, 0.45],
  },
  blackcurrent: {
    debris: { scrap: 4, cable: 1.5, can: 1.5, plank: 0.8, rock: 1 },
    clusters: 75,
    motes: [0, 0.35],
    smoke: [
      { x: -70, y: 2, z: 30, height: 34, width: 9 },
      { x: 62, y: 4, z: -48, height: 30, width: 8 },
      { x: 20, y: 6, z: 74, height: 40, width: 11 },
    ],
    haze: 16,
    steam: true,
  },
  skyline: {
    debris: { paper: 3, can: 1.5, cable: 0.8, leaf: 3, rock: 1.5, scrap: 0.8 },
    clusters: 75,
    plants: { species: [GRASS, WEED, WEED, SHRUB], wall: 12, open: 0, on: [], beds: ['planter'], height: [0.12, 0.4] },
    plantTint: '#a9b48c',
    motes: [0.16, 0.35],
    steam: true,
  },
  range: {
    debris: { rock: 4, casing: 4, plank: 0.8, can: 0.6, leaf: 1.5 },
    clusters: 80,
    plants: { species: [GRASS, GRASS, WEED, STALKS], wall: 90, open: 90, on: ['dirt'], height: [0.08, 0.32] },
    plantTint: '#c4bd85',
    motes: [0.22, 0.3],
  },
};

export function themeOf(id: string): DetailTheme {
  return { ...BASE, ...THEMES[id] };
}
