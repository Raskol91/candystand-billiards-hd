import { L, LList, LPoint, LRect } from '../../js/lingo.js';

export const DIFFICULTIES = Object.freeze({
  beginner: Object.freeze({ label: 'Beginner', paths: 6, powers: Object.freeze([1]), steps: 4096, trials: 6, aimError: 2.5, powerError: 0.18, mistake: 0.5 }),
  easy: Object.freeze({ label: 'Easy', paths: 12, powers: Object.freeze([1, 0.8, 1.15]), steps: 8192, trials: 36, aimError: 0.7, powerError: 0.08, mistake: 0.15 }),
  original: Object.freeze({ label: 'Original' }),
  hard: Object.freeze({ label: 'Hard', paths: 36, powers: Object.freeze([1, 0.75, 0.9, 1.15, 1.35]), steps: 24576, trials: 96, aimError: 0, powerError: 0, mistake: 0 }),
});

const STORAGE_KEY = 'candystand.billiards.difficulty.v1';
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const numberAt = (list, index) => L.num(L.getAt(list, index));

export function normalizeDifficulty(value) {
  return Object.hasOwn(DIFFICULTIES, value) ? value : 'original';
}

export function readDifficulty() {
  try { return normalizeDifficulty(localStorage.getItem(STORAGE_KEY)); }
  catch { return 'original'; }
}

export function rememberDifficulty(value) {
  try { localStorage.setItem(STORAGE_KEY, normalizeDifficulty(value)); }
  catch { return false; }
  return true;
}

export function clonePosition(value) {
  if (value instanceof L.LFloat) return L.f(value.v);
  if (value instanceof LPoint) return new LPoint(clonePosition(value.h), clonePosition(value.v));
  if (value instanceof LRect) return new LRect(...[value.l, value.t, value.r, value.b].map(clonePosition));
  if (value instanceof LList) return LList.from(value.map(clonePosition));
  if (value instanceof L.PropList) {
    const result = new L.PropList();
    result.keys = value.keys.map(clonePosition);
    result.vals = value.vals.map(clonePosition);
    return result;
  }
  if (value && typeof value === 'object') {
    if (value.lib !== undefined && value.slot !== undefined) return { lib: value.lib, slot: value.slot };
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clonePosition(entry)]));
  }
  return value;
}

function copyPosition(source, target) {
  for (const key of Object.keys(target)) delete target[key];
  for (const [key, value] of Object.entries(source)) target[key] = value instanceof LList && value.length > 300 ? value : clonePosition(value);
}

function validPlacement(globals, point) {
  const horizontal = L.num(point.h), vertical = L.num(point.v);
  if (horizontal < L.num(globals.bumperledge) + 1 || horizontal > L.num(globals.bumperredge) - 1 ||
      vertical < L.num(globals.bumpertedge) + 1 || vertical > L.num(globals.bumperbedge) - 1) return false;
  if (globals.gametype === '#eightball' && horizontal < L.num(globals.rspoth)) return false;
  for (let index = 2; index <= L.num(globals.numballs); index++) {
    if (!numberAt(globals.ballenab, index)) continue;
    if ((horizontal - numberAt(globals.ballh, index)) ** 2 + (vertical - numberAt(globals.ballv, index)) ** 2 < L.num(globals.ballsquare)) return false;
  }
  return true;
}

function placementFallback(globals) {
  const left = globals.gametype === '#eightball' ? L.num(globals.rspoth) + 18 : L.num(globals.bumperledge) + 18;
  for (let horizontal = left; horizontal < L.num(globals.bumperredge) - 16; horizontal += 24) {
    for (let vertical = L.num(globals.bumpertedge) + 18; vertical < L.num(globals.bumperbedge) - 16; vertical += 24) {
      const point = new LPoint(horizontal, vertical);
      if (validPlacement(globals, point)) return point;
    }
  }
  return null;
}

function candidatesFor(analysis, profile, inHand) {
  const globals = analysis.G;
  const cue = new LPoint(numberAt(globals.ballh, 1), numberAt(globals.ballv, 1));
  const fallback = inHand ? placementFallback(globals) : cue;
  const paths = [], banks = [], contacts = [], kicks = [];
  const targets = Array.from(globals.targets, L.num);
  const add = (list, target, point, from, force, bank = false, contact = false) => {
    if (!from || (inHand && !validPlacement(globals, from))) return;
    L.setAt(globals.ballh, 1, from.h);
    L.setAt(globals.ballv, 1, from.v);
    list.push({ target, angle: L.num(analysis.M.targeting(point.h, point.v)), force: clamp(force, 1, L.num(globals.maxspeed)),
      from: { h: L.num(from.h), v: L.num(from.v) }, bank, contact });
  };
  for (let targetIndex = 1; targetIndex <= targets.length; targetIndex++) {
    const target = targets[targetIndex - 1];
    const start = numberAt(globals.pocketindex, targetIndex);
    const count = numberAt(globals.pocketcnt, targetIndex);
    for (let pocket = 0; pocket < count; pocket++) {
      const index = start + pocket;
      const from = inHand ? L.getAt(globals.inhandpoint, index) : cue;
      const force = numberAt(globals.strength, index);
      const directAllowed = !L.truth(globals.mustbank) || numberAt(globals.ballh, target + 1) < L.num(globals.rspoth);
      if (directAllowed) add(paths, target, L.getAt(globals.targetpoint, index), from, force);
      for (const name of ['targetphantom1', 'targetphantom2', 'targetphantom3', 'targetphantom4']) {
        add(banks, target, L.getAt(globals[name], index), from, force, true);
      }
    }
    const center = new LPoint(numberAt(globals.ballh, target + 1), numberAt(globals.ballv, target + 1));
    add(contacts, target, center, fallback, 10, false, true);
    for (const point of [new LPoint(2 * L.num(globals.bumperledge) - L.num(center.h), center.v),
      new LPoint(2 * L.num(globals.bumperredge) - L.num(center.h), center.v),
      new LPoint(center.h, 2 * L.num(globals.bumpertedge) - L.num(center.v)),
      new LPoint(center.h, 2 * L.num(globals.bumperbedge) - L.num(center.v))]) {
      add(kicks, target, point, fallback, L.num(globals.maxspeed) * 0.85, true, true);
    }
  }
  L.setAt(globals.ballh, 1, cue.h);
  L.setAt(globals.ballv, 1, cue.v);
  const selected = L.truth(globals.mustbank) && !paths.length ? [...kicks, ...banks, ...contacts]
    : profile.label === 'Hard' ? [...paths.slice(0, 24), ...contacts.slice(0, 4), ...banks.slice(0, 4), ...kicks.slice(0, 4)] : [...paths.slice(0, profile.paths - 2), ...contacts.slice(0, 2)];
  const limited = selected.slice(0, profile.paths);
  if (!limited.length) limited.push(...banks.slice(0, profile.paths));
  return { paths: limited, contacts, targets };
}

export function startTrial(analysis, position, shot, compact = true) {
  copyPosition(position, analysis.G);
  const globals = analysis.G;
  globals.eval = 1;
  L.setAt(globals.ballh, 1, shot.from.h);
  L.setAt(globals.ballv, 1, shot.from.v);
  globals.aimdir = L.f(shot.angle);
  globals.aimforce = L.f(shot.force);
  analysis.M.fireball();
  analysis.trialBallCount = globals.numballs;
  if (compact) {
    let last = L.num(globals.numballs);
    while (last > 2 && !numberAt(globals.ballenab, last) && numberAt(globals.ballspeed, last) === 0) last--;
    globals.numballs = last;
  }
}

export function stepTrial(analysis) {
  analysis.M.moveball();
  if (L.truth(analysis.G.mustbank)) analysis.M.dispball();
}

export function finishTrial(analysis, targets, shot) {
  const globals = analysis.G;
  if (analysis.trialBallCount !== undefined) globals.numballs = analysis.trialBallCount;
  const pocketed = Array.from(globals.turnpocketed, L.num);
  const firstHit = L.num(globals.firsthit);
  const player = L.num(globals.player);
  const ownPots = pocketed.filter(index => targets.includes(index - 1)).length;
  const cueSunk = pocketed.includes(1);
  const behindLine = L.truth(globals.behindline);
  const railCount = Array.from(globals.rails, L.num).reduce((sum, rails) => sum + rails, 0);
  let remaining = targets.filter(target => numberAt(globals.ballenab, target + 1));
  if (globals.gametype === '#eightball' && !remaining.length && numberAt(globals.ballenab, 9)) remaining = [8];
  if (globals.gametype === '#nineball') remaining = Array.from({ length: 9 }, (_, index) => index + 1).filter(target => numberAt(globals.ballenab, target + 1)).slice(0, 1);
  const nearest = remaining.length ? Math.min(...remaining.map(target => Math.hypot(
    numberAt(globals.ballh, 1) - numberAt(globals.ballh, target + 1),
    numberAt(globals.ballv, 1) - numberAt(globals.ballv, target + 1)))) : 0;
  if (globals.gametype === '#straightpool') {
    globals.addamount = ownPots * 10;
    globals.whoadd = player;
  }
  analysis.M.gamelogic();
  if (globals.gametype === '#straightpool' && globals.mode === '#stopped' && !L.truth(globals.gameover)) {
    for (let frame = 0; frame < 320 && (L.num(globals.addamount) > 0 || L.num(globals.subamount) > 0); frame++) analysis.M.addscore();
    analysis.M.gamelogic();
  }
  const won = L.truth(globals.gameover) && L.num(globals.winner) === player;
  const lost = L.truth(globals.gameover) && !won;
  const legal = targets.includes(firstHit) && !cueSunk && !behindLine && !L.truth(globals.scratch) && !lost;
  const score = won ? 1000000 - railCount * 4 - shot.force * 0.02 : lost ? -1000000 : (legal ? 1000 : -100000) + ownPots * 10000 - railCount * 4 - (shot.bank ? 4 : 0) + 50 / (1 + nearest / 80);
  return { ...shot, score, legal, won, lost, ownPots, cueSunk, firstHit, railCount };
}

export class DifficultyController {
  constructor(director, difficulty, createAnalysis) {
    this.director = director;
    this.id = normalizeDifficulty(difficulty);
    this.rngState = (director.seed ^ 0x6d2b79f5) >>> 0;
    this.locked = false;
    this.generation = 0;
    const original = this.original = Object.fromEntries(['computeshots', 'evaluateshot', 'gamestart', 'checknewgame'].map(name => [name, director.M[name]]));
    director.M.gamestart = (...args) => {
      this.generation++;
      this.locked = true;
      return original.gamestart(...args);
    };
    director.M.checknewgame = (...args) => {
      const result = original.checknewgame(...args);
      if (L.num(director.G.framego) === 30) { this.locked = false; this.generation++; }
      return result;
    };
    director.M.computeshots = (...args) => {
      if (!this.active) return original.computeshots(...args);
      const analysis = this.analysis ||= createAnalysis();
      copyPosition(clonePosition(director.G), analysis.G);
      analysis.rng.state = this.rngState;
      const result = analysis.M.computeshots(...args);
      this.rngState = analysis.rng.state;
      this.position = clonePosition(analysis.G);
      return result;
    };
    director.M.evaluateshot = function* (...args) {
      if (!director.difficultyController.active) return yield* original.evaluateshot(...args);
      return yield* director.difficultyController.evaluate(...args);
    };
  }

  get active() {
    const globals = this.director.G;
    return this.id !== 'original' && globals.gametype !== '#contest' && L.getAt(globals.playertype, this.director.player) === '#computer';
  }

  set(value) {
    if (this.locked) return false;
    this.id = normalizeDifficulty(value);
    this.generation++;
    return true;
  }

  random() {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let mixed = this.rngState;
    mixed = Math.imul(mixed ^ mixed >>> 15, mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ mixed >>> 7, mixed | 61);
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
  }

  *evaluate(debug, inHand) {
    const director = this.director, globals = director.G;
    const generation = this.generation;
    const profile = DIFFICULTIES[this.id];
    const analysis = this.analysis;
    copyPosition(this.position, analysis.G);
    const { paths, contacts, targets } = candidatesFor(analysis, profile, L.truth(inHand));
    const trials = [];
    let steps = 0, completed = 0;
    globals.eval = 1;
    search: for (const multiplier of profile.powers) {
      for (const path of paths) {
        if (steps >= profile.steps || completed >= profile.trials) break search;
        if (path.contact && multiplier !== 1) continue;
        if (path.bank && trials.some(trial => trial.legal && trial.ownPots > 0)) continue;
        const shot = { ...path, force: clamp(path.force * multiplier, 1, L.num(globals.maxspeed)) };
        startTrial(analysis, this.position, shot);
        let trialSteps = 0;
        while (analysis.G.mode === '#move' && trialSteps < 768 && steps < profile.steps) {
          stepTrial(analysis);
          steps++;
          trialSteps++;
          if (steps % 32 === 0) {
            globals.trackdir = shot.angle;
            director.M.showpointer(numberAt(globals.ballh, 1), numberAt(globals.ballv, 1), 1, shot.angle);
            yield 'updatestage';
            if (generation !== this.generation || this.originalThinkInterrupted()) return;
          }
        }
        if (analysis.G.mode !== '#move') {
          const result = finishTrial(analysis, targets, shot);
          trials.push(result);
          completed++;
          if (result.won && result.railCount === 0) break search;
        }
      }
    }
    if (generation !== this.generation || L.truth(globals.interrupt)) return;
    trials.sort((first, second) => second.score - first.score);
    const legal = trials.filter(trial => trial.legal || trial.won);
    const choices = legal.length ? legal : trials;
    let chosen = choices[0];
    if (choices.length > 1 && this.random() < profile.mistake) chosen = choices[1 + Math.floor(this.random() * Math.min(2, choices.length - 1))];
    if (!chosen) chosen = contacts[0] || paths[0];
    if (!chosen) {
      const from = L.truth(inHand) ? placementFallback(globals) : null;
      chosen = { angle: 180, force: 10, from: { h: from ? L.num(from.h) : numberAt(globals.ballh, 1), v: from ? L.num(from.v) : numberAt(globals.ballv, 1) }, legal: false, fallback: true };
    }
    const aimError = (this.random() - this.random()) * profile.aimError;
    const powerError = (this.random() - this.random()) * profile.powerError;
    const aim = chosen.angle + aimError;
    globals.aimdir = L.f(aim < 0 || aim >= 360 ? ((aim % 360) + 360) % 360 : aim);
    globals.aimforce = L.f(clamp(chosen.force * (1 + powerError), 1, L.num(globals.maxspeed)));
    globals.gotoh = chosen.from.h;
    globals.gotov = chosen.from.v;
    globals.trackdir = chosen.angle;
    this.lastSearch = { steps, completed, chosen: { ...chosen }, difficulty: this.id };
  }

  originalThinkInterrupted() {
    return L.truth(this.director.M.thinktimeout(0, 1));
  }
}
