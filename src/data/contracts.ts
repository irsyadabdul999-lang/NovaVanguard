import type { ActiveContract, ContractClaim, ContractMetric, RunStats, SaveData, ShipId } from '../types';
import { getShip } from './ships';

export interface ContractTemplate {
  id: string;
  metric: ContractMetric;
  cumulative: boolean;
  base: number;
  step: number;
  max: number;
  /** reward scaling: base coins + per target */
  rewardBase: number;
  rewardPer: number;
  needsShip: boolean;
  text: (target: number, shipName?: string) => string;
}

const fmt = (n: number): string => Math.round(n).toLocaleString('id-ID');

export const CONTRACT_TEMPLATES: ContractTemplate[] = [
  { id: 'nearMissRun', metric: 'nearMissRun', cumulative: false, base: 5, step: 2, max: 25, rewardBase: 150, rewardPer: 20, needsShip: false, text: (t) => `Dapatkan ${t} Near Miss dalam 1 run` },
  { id: 'crystalKillsShipRun', metric: 'crystalKillsShipRun', cumulative: false, base: 2, step: 1, max: 6, rewardBase: 120, rewardPer: 45, needsShip: true, text: (t, s) => `Hancurkan ${t} Crystal Meteor dalam 1 run memakai ${s}` },
  { id: 'waveNoMineDamage', metric: 'waveNoMineDamage', cumulative: false, base: 4, step: 1, max: 8, rewardBase: 180, rewardPer: 40, needsShip: false, text: (t) => `Capai Wave ${t} tanpa terkena damage dari Ranjau` },
  { id: 'bossKill', metric: 'bossKill', cumulative: true, base: 1, step: 1, max: 5, rewardBase: 200, rewardPer: 120, needsShip: false, text: (t) => `Kalahkan ${t} Bos` },
  { id: 'bossTierKill', metric: 'bossTierKill', cumulative: true, base: 1, step: 1, max: 3, rewardBase: 350, rewardPer: 200, needsShip: false, text: (t) => `Kalahkan ${t} Bos MK-II atau lebih tinggi` },
  { id: 'situationalRun', metric: 'situationalRun', cumulative: false, base: 3, step: 1, max: 6, rewardBase: 140, rewardPer: 35, needsShip: false, text: (t) => `Aktifkan ${t} Buff Situasional dalam 1 run` },
  { id: 'killsRun', metric: 'killsRun', cumulative: false, base: 60, step: 40, max: 400, rewardBase: 150, rewardPer: 1.5, needsShip: false, text: (t) => `Hancurkan ${fmt(t)} rintangan dalam 1 run` },
  { id: 'scoreRun', metric: 'scoreRun', cumulative: false, base: 20000, step: 15000, max: 200000, rewardBase: 180, rewardPer: 0.001, needsShip: false, text: (t) => `Capai skor ${fmt(t)} dalam 1 run` },
  { id: 'sectorReach', metric: 'sectorReach', cumulative: false, base: 2, step: 1, max: 4, rewardBase: 200, rewardPer: 90, needsShip: false, text: (t) => `Capai Sektor ${t} dalam 1 run` },
  { id: 'eventsRun', metric: 'eventsRun', cumulative: false, base: 2, step: 1, max: 6, rewardBase: 150, rewardPer: 40, needsShip: false, text: (t) => `Selamat melewati ${t} Event Gelombang dalam 1 run` },
  { id: 'skillUsesRun', metric: 'skillUsesRun', cumulative: false, base: 6, step: 4, max: 30, rewardBase: 120, rewardPer: 12, needsShip: false, text: (t) => `Aktifkan Skill Aktif ${t}× dalam 1 run` },
  { id: 'droneKills', metric: 'droneKills', cumulative: true, base: 8, step: 6, max: 40, rewardBase: 150, rewardPer: 12, needsShip: false, text: (t) => `Hancurkan ${t} Rogue Hunter Drone` },
  { id: 'coinsRun', metric: 'coinsRun', cumulative: false, base: 300, step: 250, max: 3000, rewardBase: 120, rewardPer: 0.25, needsShip: false, text: (t) => `Kumpulkan ${fmt(t)} koin dalam 1 run` },
  { id: 'comboRun', metric: 'comboRun', cumulative: false, base: 5, step: 2, max: 10, rewardBase: 150, rewardPer: 35, needsShip: false, text: (t) => `Capai Combo ×${t} dalam 1 run` },
  { id: 'timeRun', metric: 'timeRun', cumulative: false, base: 2, step: 1, max: 6, rewardBase: 150, rewardPer: 60, needsShip: false, text: (t) => `Bertahan ${t} menit dalam 1 run` },
];

const TEMPLATE_MAP = Object.fromEntries(CONTRACT_TEMPLATES.map((t) => [t.id, t])) as Record<string, ContractTemplate>;
const METRICS: ContractMetric[] = CONTRACT_TEMPLATES.map((t) => t.metric);

let contractSeq = 1;

export function newContract(save: SaveData, excludeTemplateIds: string[] = []): ActiveContract {
  const level = Math.max(0, save.stats.totalRuns);
  const owned = save.unlocked;
  const pool = CONTRACT_TEMPLATES.filter((t) => !excludeTemplateIds.includes(t.id) && (!t.needsShip || owned.length > 0));
  const candidates = pool.length > 0 ? pool : CONTRACT_TEMPLATES;
  const tpl = candidates[Math.floor(Math.random() * candidates.length)];
  const steps = Math.min(4, Math.floor(level / 3) + Math.floor(Math.random() * 2));
  const target = Math.min(tpl.max, tpl.base + steps * tpl.step);
  const shipId: ShipId | null = tpl.needsShip ? owned[Math.floor(Math.random() * owned.length)] : null;
  const reward = Math.round(tpl.rewardBase + target * tpl.rewardPer);
  const shipName = shipId ? `${getShip(shipId).code} ${getShip(shipId).name}` : undefined;
  return { uid: `c${Date.now().toString(36)}${contractSeq++}`, template: tpl.id, metric: tpl.metric, cumulative: tpl.cumulative, target, shipId, progress: 0, reward, done: false, title: tpl.text(target, shipName) };
}

/** make sure exactly 3 contracts are active (mutates the draft) */
export function ensureContracts(d: SaveData): void {
  const seen = new Set(d.contracts.map((c) => c.template));
  for (const c of d.contracts) if (!TEMPLATE_MAP[c.template]) c.template = CONTRACT_TEMPLATES[0].id;
  let guard = 0;
  while (d.contracts.length < 3 && guard++ < 10) {
    const c = newContract(d, [...seen]);
    seen.add(c.template);
    d.contracts.push(c);
  }
  while (d.contracts.length > 3) d.contracts.pop();
}

/** value a finished run contributes to a contract (0 when the contract requires another ship) */
export function metricValue(run: RunStats, metric: ContractMetric, shipId: ShipId | null): number {
  switch (metric) {
    case 'nearMissRun': return run.nearMisses;
    case 'crystalKillsShipRun': return shipId && run.shipId === shipId ? run.crystalKills : 0;
    case 'waveNoMineDamage': return run.mineDamage === 0 ? run.wave : 0;
    case 'bossKill': return run.bossKills;
    case 'bossTierKill': return run.bossTiersKilled.filter((t) => t >= 2).length;
    case 'situationalRun': return run.situationalPicked;
    case 'killsRun': return run.kills + run.enemies;
    case 'scoreRun': return run.score;
    case 'sectorReach': return run.sector;
    case 'eventsRun': return run.eventsSurvived;
    case 'skillUsesRun': return run.skillsUsed;
    case 'droneKills': return run.droneKills;
    case 'coinsRun': return run.coins.total;
    case 'comboRun': return run.maxCombo;
    case 'timeRun': return Math.floor(run.time / 60);
    default: return 0;
  }
}

export function contractText(metric: ContractMetric, target: number, shipName?: string): string {
  const tpl = CONTRACT_TEMPLATES.find((t) => t.metric === metric);
  return tpl ? tpl.text(target, shipName) : 'Misi';
}

export function isContractMetric(v: unknown): v is ContractMetric {
  return typeof v === 'string' && METRICS.includes(v as ContractMetric);
}

/** apply a finished run to all active contracts (mutates the draft) */
export function applyRunToContracts(d: SaveData, run: RunStats): void {
  for (const c of d.contracts) {
    if (c.done) continue;
    const v = metricValue(run, c.metric, c.shipId);
    c.progress = c.cumulative ? c.progress + v : Math.max(c.progress, v);
    if (c.progress >= c.target) { c.progress = c.target; c.done = true; }
  }
}

/** "Klaim" pressed on one finished contract: bank its reward, free the slot and refill it (mutates the draft).
 *  Returns the paid reward, or null when the contract does not exist or has not reached its target yet. */
export function claimContract(d: SaveData, uid: string): ContractClaim | null {
  const c = d.contracts.find((x) => x.uid === uid);
  if (!c || !c.done) return null;
  d.coins += c.reward;
  d.stats.totalCoins += c.reward;
  d.stats.contractsDone += 1;
  d.contracts = d.contracts.filter((x) => x !== c);
  ensureContracts(d);
  return { uid: c.uid, title: c.title, reward: c.reward };
}
