export interface SectorDef {
  id: number;
  name: string;
  tagline: string;
  fog: string;        // scene fog colour
  fogNear: number;
  fogFar: number;
  ambient: string;
  hemiSky: string;
  hemiGround: string;
  keyLight: string;
  nebula: [string, string, string]; // RGB tints for 3 nebula clouds
  star: string;      // star tint
  dust: string;      // dust particle tint
  warp: number;      // star warp multiplier
  hazardBias: string[]; // obstacles that appear more often
}

export const SECTORS: SectorDef[] = [
  { id: 1, name: 'Asteroid Belt', tagline: 'Sabuk asteroid biru dingin — tempat latihan armada.',
    fog: '#060a13', fogNear: 60, fogFar: 230, ambient: '#1b2a44', hemiSky: '#4f7fb8', hemiGround: '#0b1020', keyLight: '#bcd8ff',
    nebula: ['#1d4b7a', '#2b6c9c', '#123052'], star: '#dbeafe', dust: '#7fb4e8', warp: 1,
    hazardBias: ['rockM', 'rockL', 'rockS'] },
  { id: 2, name: 'Ion Nebula', tagline: 'Awan ion teal–ungu yang membebaskan listrik',
    fog: '#0a0f1e', fogNear: 50, fogFar: 210, ambient: '#233a5c', hemiSky: '#3fb8b0', hemiGround: '#1a0f2e', keyLight: '#7ff0e0',
    nebula: ['#0f8f8c', '#6a2fb0', '#2f6fa0'], star: '#d2fff6', dust: '#6ee7d8', warp: 1.25,
    hazardBias: ['crystal', 'drone', 'magma', 'gate'] },
  { id: 3, name: 'Solar Storm', tagline: 'Angin bara oranye-merah dari bintang yang murka.',
    fog: '#160a08', fogNear: 45, fogFar: 200, ambient: '#4a2a1c', hemiSky: '#ff9a4a', hemiGround: '#2a0b0b', keyLight: '#ffc38a',
    nebula: ['#d9480f', '#b21e1e', '#f59e0b'], star: '#ffe6cc', dust: '#ff9f5a', warp: 1.5,
    hazardBias: ['magma', 'comet', 'iron', 'mine'] },
  { id: 4, name: 'Deep Void', tagline: 'Shattered Sector — kehampaan indigo pekat dengan partikel kosmik kontras tinggi.',
    fog: '#04030c', fogNear: 55, fogFar: 240, ambient: '#2a2450', hemiSky: '#6b4fd8', hemiGround: '#05030f', keyLight: '#c9b8ff',
    nebula: ['#3b1f7a', '#4c1d95', '#0e7490'], star: '#ffffff', dust: '#c4b5fd', warp: 1.8,
    hazardBias: ['anomaly', 'iron', 'satellite', 'comet', 'gate'] },
];

export function getSector(index: number): SectorDef {
  return SECTORS[Math.max(0, Math.min(SECTORS.length - 1, index))];
}
