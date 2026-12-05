/* Nucleo del motore: battaglia, entità, stati, danni. Deterministico, passo DT, coordinate in celle.
   I valori vengono da SIM_DB (sim/build_db.py); le regole di comportamento sono descritte in sim/FIDELITY.md. */
(function (S) {
  'use strict';

  const DT = 0.05, DURATION = 180, GRID = 44, EDGE = 3, INSET = 0.25;
  S.DT = DT; S.DURATION = DURATION; S.GRID = GRID; S.EDGE = EDGE; S.INSET = INSET;
  // costanti dai file di gioco (globals.json, nov. 2024); il modo d'uso è la nostra interpretazione
  S.CONST = {
    revealPercent: 50,       // HIDDEN_BUILDING_APPEAR_DESTRUCTION_PERCENTAGE
    candidates: 3,           // TARGET_LIST_SIZE
    engageRadius: 7,         // CHAR_VS_CHAR_RADIUS_FOR_ATTACKER
    castleRadius: 13,        // CLAN_CASTLE_RADIUS
    undergroundSpeed: 0.7,   // UNDERGROUND_UNIT_GROUND_SPEED_PERCENTAGE
    healStack: [100, 100, 90, 90, 70, 40, 10, 0],   // HEAL_STACK_PERCENT: resa della n-esima guaritrice sullo stesso ferito
    heroRage: 0.5,           // HERO_RAGE_MULTIPLIER e HERO_RAGE_SPEED_MULTIPLIER
    minerHide: 1,            // MINER_HIDE_TIME: il minatore resta allo scoperto prima di tornare sotto
  };
  // modificatori di difficoltà (note di rilascio Supercell, aggiornamento del 27/4/2026): percentuali su danno
  // delle difese, vita/danno degli eroi e dei guardiani in difesa, vita/danno degli eroi in attacco (negativo).
  // L'equipaggiamento ridotto di esports (-3/-6 livelli) non è modellato.
  S.DIFFICULTY = {
    none: {defenseDps: 0, defenseHeroes: 0, guardians: 0, offenseHeroes: 0},
    legend3: {defenseDps: 10, defenseHeroes: 10, guardians: 5, offenseHeroes: -5},
    legend2: {defenseDps: 15, defenseHeroes: 15, guardians: 10, offenseHeroes: -10},
    legend1: {defenseDps: 20, defenseHeroes: 20, guardians: 20, offenseHeroes: -20},
    esports: {defenseDps: 25, defenseHeroes: 25, guardians: 20, offenseHeroes: -20},
  };

  // gli ascoltatori registrati dai moduli: destroyed(battle, building), death(battle, unit), deploy(battle, unit),
  // hit(battle, attacker, target, damage), step(battle)
  S.hooks = {destroyed: [], death: [], deploy: [], hit: [], step: [], spawn: []};

  const hypot = Math.hypot;
  S.dist = (a, b) => hypot(a.x - b.x, a.y - b.y);
  S.rectDistance = (px, py, b, inset = INSET) => {
    const dx = Math.max(b.left + inset - px, 0, px - (b.left + b.size - inset));
    const dy = Math.max(b.top + inset - py, 0, py - (b.top + b.size - inset));
    return hypot(dx, dy);
  };
  /* distanza da un punto a un'entità: bordo colpibile per gli edifici, centro per le unità */
  S.reach = (x, y, e) => e.type === 'building' ? S.rectDistance(x, y, e, e.wall ? 0 : INSET) : hypot(e.x - x, e.y - y);

  /* livello da usare: quello indicato, altrimenti il più alto disponibile a quel Municipio */
  S.levelRow = (spec, hall, level) => {
    const rows = spec.dataLevels || [];
    if (!rows.length) return {level: 0, hp: 1000};
    if (level) return rows.find(r => r.level === level) || rows[rows.length - 1];
    let best = null;
    for (const r of rows) if ((r.th || 1) <= hall) best = r;
    return best || rows[0];
  };

  class Battle {
    /* layout: {objects: [{type, x, y, level?, variant?}]}; options: vedi README in sim/FIDELITY.md */
    constructor(layout, db, options = {}) {
      if (typeof options === 'number') options = {attackerTH: options, defenderTH: options};
      this.db = db;
      this.options = options;
      this.defenderTH = options.defenderTH || 18;
      this.attackerTH = options.attackerTH || this.defenderTH;
      this.difficulty = S.DIFFICULTY[options.difficulty] || S.DIFFICULTY.none;
      this.time = 0; this.nextId = 1;
      this.buildings = []; this.traps = []; this.units = []; this.zones = []; this.pending = []; this.effects = [];
      this.unsupported = new Set(); this.notes = new Set(); this.log = [];
      this.deployedSpace = 0; this.spellSpace = 0; this.destroyedCount = 0; this.wallVersion = 0; this.version = 0;
      this.rubble = []; this.deployed = [];
      for (const o of layout.objects || []) this.addObject(o);
      this.total = this.buildings.filter(b => b.counts).length;
      if (S.setup) for (const f of S.setup) f(this, layout);
      this.rebuildGrid();
    }

    addObject(o) {
      const trap = this.db.traps[o.type];
      if (trap) {
        const row = S.levelRow(trap, this.defenderTH, o.level);
        this.traps.push({type: 'trap', id: this.nextId++, code: o.type, spec: trap, row, x: o.x + trap.size / 2,
                         y: o.y + trap.size / 2, armed: true, mode: o.mode});
        return;
      }
      const spec = this.db.buildings[o.type];
      if (!spec) { this.unsupported.add(o.type); return; }
      const row = S.levelRow(spec, this.defenderTH, o.level);
      const wall = o.type === 'W';
      const b = {type: 'building', side: 'defense', id: this.nextId++, code: o.type, spec, row, size: spec.size,
                 left: o.x, top: o.y, x: o.x + spec.size / 2, y: o.y + spec.size / 2, variant: o.variant, mode: o.mode,
                 wall, category: spec.category, hp: row.hp || 1000, fx: {}, mod: {}, dead: false, weapon: null, hidden: false};
      if (spec.category === 'decoration') { b.counts = false; this.decor = this.decor || []; this.decor.push(b); return; }
      b.max = b.hp;
      b.counts = !wall;
      b.resource = ['resource', 'townhall', 'castle'].includes(spec.category);
      b.defense = spec.category === 'defense';
      // modificatore di difficoltà: più danno alle difese (non più vita), permanente per tutta la battaglia
      if (b.defense && this.difficulty.defenseDps) b.fx.difficulty = {dmg: this.difficulty.defenseDps, until: Infinity};
      this.buildings.push(b);
    }

    /* ---------- stato ---------- */

    get destruction() { return this.total ? Math.floor(100 * this.destroyedCount / this.total + 1e-9) : 0; }
    get townHallDown() { return this.buildings.some(b => b.code === 'TH' && b.dead); }
    get stars() {
      if (this.total && this.destroyedCount === this.total) return 3;
      return (this.destruction >= 50 ? 1 : 0) + (this.townHallDown ? 1 : 0);
    }
    get over() { return this.time >= DURATION - 1e-9 || (this.total > 0 && this.destroyedCount === this.total); }
    alive(side) { return this.units.filter(u => u.side === side && !u.dead); }

    spec(id) {
      const d = this.db;
      return d.troops[id] || d.siege[id] || d.heroes[id] || d.pets[id] || d.summons[id] || d.guardians[id] || null;
    }

    /* ---------- griglia degli ostacoli (mezze celle) ---------- */

    rebuildGrid() {
      const RES = 2, SIDE = (GRID + 2 * EDGE) * RES;
      this.RES = RES; this.SIDE = SIDE;
      this.wallAt = new Array(SIDE * SIDE).fill(null);
      this.solid = new Uint8Array(SIDE * SIDE);
      for (const b of this.buildings) if (!b.dead) this.mark(b, true);
    }

    mark(b, present) {
      const {RES, SIDE} = this, inset = b.wall ? 0 : 0.5;
      const from = v => Math.max(0, Math.ceil((v + EDGE + inset) * RES - 0.5));
      const to = v => Math.min(SIDE - 1, Math.floor((v + EDGE - inset) * RES - 0.5));
      for (let j = from(b.top); j <= to(b.top + b.size); j++)
        for (let i = from(b.left); i <= to(b.left + b.size); i++)
          if (b.wall) this.wallAt[j * SIDE + i] = present ? b : null; else this.solid[j * SIDE + i] = present ? 1 : 0;
    }

    /* ---------- stati temporanei ---------- */

    /* ogni effetto ha una chiave: la stessa chiave si rinnova invece di sommarsi */
    status(e, key, data, duration) {
      const until = this.time + duration, old = e.fx[key];
      if (old && old.until > until && !data.replace) return;
      e.fx[key] = {...data, until};
    }

    /* somma gli effetti: tra bonus (o penalità) dello stesso tipo vale il maggiore, non si sommano */
    refresh(e) {
      let dmg = 0, speed = 0, rate = 0, slowMove = 0, slowRate = 0, reduce = 0, invisible = false, frozen = false,
        jump = false, untouchable = false, angry = false, poison = 0;
      for (const key in e.fx) {
        const f = e.fx[key];
        if (f.until <= this.time + 1e-9) { delete e.fx[key]; continue; }
        if (f.dmg > dmg) dmg = f.dmg;
        if (f.speed > speed) speed = f.speed;
        if (f.rate > rate) rate = f.rate;
        if (f.slowMove > slowMove) slowMove = f.slowMove;
        if (f.slowRate > slowRate) slowRate = f.slowRate;
        if (f.reduce > reduce) reduce = f.reduce;
        if (f.poison > poison) poison = f.poison;
        invisible = invisible || !!f.invisible; frozen = frozen || !!f.frozen; jump = jump || !!f.jump;
        untouchable = untouchable || !!f.untouchable; angry = angry || !!f.angry;
      }
      e.mod = {dmg: 1 + dmg / 100, speed, rate: (1 + rate / 100) * (1 - Math.min(95, slowRate) / 100),
               move: 1 - Math.min(95, slowMove) / 100, reduce, invisible, frozen, jump, untouchable, angry, poison};
      return e.mod;
    }

    /* ---------- danni e cure ---------- */

    /* kind: 'attack' | 'splash' | 'spell' | 'ability' | 'trap' | 'death'. Restituisce il danno inflitto. */
    damage(target, amount, source, kind = 'attack') {
      if (!target || target.dead || !(amount > 0)) return 0;
      this.refresh(target);
      if (target.mod.untouchable) return 0;
      if (target.mod.reduce) amount *= 1 - Math.min(100, target.mod.reduce) / 100;
      const dealt = Math.min(amount, target.hp);
      target.hp -= amount;
      for (const f of S.hooks.hit) f(this, source, target, dealt, kind);
      if (target.hp <= 1e-9) {
        if (target.type === 'unit') this.killUnit(target); else this.destroy(target);
      }
      return dealt;
    }

    heal(unit, amount) {
      if (unit.dead || unit.spec.noHeal || unit.type !== 'unit') return;
      unit.hp = Math.min(unit.max, unit.hp + amount);
    }

    destroy(b) {
      if (b.dead) return;
      b.dead = true; b.hp = 0;
      this.mark(b, false);
      this.version++;
      if (b.wall) this.wallVersion++;
      else {
        if (b.counts) this.destroyedCount++;
        this.rubble.push({x: b.x, y: b.y, size: b.size, at: this.time, used: false});
        this.log.push({t: +this.time.toFixed(2), event: 'distrutto', code: b.code});
      }
      this.effects.push({kind: 'rubble', x: b.x, y: b.y, r: b.size / 2, until: this.time + 0.5});
      for (const f of S.hooks.destroyed) f(this, b);
    }

    killUnit(u) {
      if (u.dead) return;
      // gli ascoltatori possono salvare l'unità (abilità dell'eroe, fenice) rimettendole dei punti vita
      u.hp = 0;
      for (const f of S.hooks.death) { f(this, u); if (u.hp > 0) return; }
      u.dead = true;
      this.effects.push({kind: 'death', x: u.x, y: u.y, until: this.time + 0.3});
    }

    /* ---------- comandi dell'attaccante ---------- */

    canDeploy(x, y) {
      if (x < -EDGE || y < -EDGE || x > GRID + EDGE || y > GRID + EDGE) return false;
      // zona rossa: entro una cella da un edificio ancora in piedi (i muri non la creano)
      return !this.buildings.some(b => !b.wall && !b.dead && x > b.left - 1 && x < b.left + b.size + 1
        && y > b.top - 1 && y < b.top + b.size + 1);
    }

    /* crea un'unità; opts: {level, hall, parent, hp, silent} */
    spawn(id, x, y, side = 'attack', opts = {}) {
      const spec = typeof id === 'string' ? this.spec(id) : id;
      if (!spec) { this.unsupported.add(String(id)); return null; }
      const hall = opts.hall || (side === 'attack' ? this.attackerTH : this.defenderTH);
      const row = S.levelRow(spec, hall, opts.level);
      const every = spec.every || 1;
      const u = {type: 'unit', id: this.nextId++, side, spec, row, x, y, hall,
                 hp: opts.hp || row.hp || 100, speed: spec.speed || 0, range: spec.range || 0.4, every,
                 flying: !!spec.flying, jumps: !!spec.jumps, tunnels: !!spec.tunnels, targets: spec.targets || 'ground',
                 housing: spec.housing || 1, kind: spec.kind, prefer: spec.prefer || null,
                 hit: row.damagePerShot != null ? row.damagePerShot : (row.dps || 0) * every,
                 cooldown: 0, target: null, path: null, moving: false, born: this.time, dead: false, fx: {}, mod: {},
                 hits: 0, locked: 0, state: {}, parent: opts.parent || null, seen: -1};
      u.max = u.hp;
      this.refresh(u);
      this.units.push(u);
      for (const f of S.hooks.spawn) f(this, u);
      return u;
    }

    /* schieramento da parte dell'attaccante: truppe, super truppe, macchine d'assedio, eroi */
    deploy(id, x, y, opts = {}) {
      const spec = this.spec(id);
      if (!spec || this.over || (!opts.anywhere && !this.canDeploy(x, y))) return null;
      const u = this.spawn(spec, x, y, 'attack', opts);
      u.deployedByPlayer = true;
      this.deployedSpace += spec.kind === 'hero' ? 25 : spec.kind === 'siege' ? 1 : spec.housing || 0;
      for (const f of S.hooks.deploy) f(this, u, opts);
      return u;
    }

    /* ---------- avanzamento ---------- */

    later(delay, run) { this.pending.push({at: this.time + delay, run}); }
    fx(kind, data, life = 0.15) { this.effects.push({kind, ...data, until: this.time + life}); }

    step() {
      if (this.over) return;
      this.time += DT;
      if (this.pending.length) {
        const due = this.pending.filter(p => this.time + 1e-9 >= p.at);
        if (due.length) {
          this.pending = this.pending.filter(p => this.time + 1e-9 < p.at);
          for (const p of due) p.run(this);
        }
      }
      for (const u of this.units) if (!u.dead) this.refresh(u);
      for (const b of this.buildings) if (!b.dead && !b.wall) this.refresh(b);
      for (const z of this.zones) z.step(this);
      this.zones = this.zones.filter(z => this.time < z.until);
      for (const u of this.units) if (!u.dead) { this.refresh(u); S.stepUnit(this, u); }
      for (const b of this.buildings) if (!b.dead && !b.wall) S.stepBuilding(this, b);
      for (const t of this.traps) if (t.armed) S.stepTrap(this, t);
      for (const f of S.hooks.step) f(this);
      if (this.effects.length) this.effects = this.effects.filter(e => this.time < e.until);
    }

    run(seconds) { for (let k = Math.round(seconds / DT); k > 0 && !this.over; k--) this.step(); return this; }

    /* riassunto dello stato, usato per i confronti e i test */
    summary() {
      return {time: +this.time.toFixed(2), destruction: this.destruction, stars: this.stars,
              units: this.units.filter(u => u.side === 'attack' && !u.dead).length};
    }
  }

  /* ---------- utilità sulle unità ---------- */

  /* un'unità dell'altro schieramento può essere presa di mira da chi colpisce "targets" */
  S.canHit = (targets, u) => targets === 'both' || (targets === 'air') === !!u.flying;
  S.exposed = u => !u.dead && !u.mod.invisible && !(u.tunnels && u.moving) && !u.state.hidden;
  S.enemies = (battle, side) => battle.units.filter(u => !u.dead && u.side !== side);
  S.unitsNear = (battle, x, y, radius, filter) =>
    battle.units.filter(u => !u.dead && hypot(u.x - x, u.y - y) <= radius && (!filter || filter(u)));
  S.buildingsNear = (battle, x, y, radius, filter) =>
    battle.buildings.filter(b => !b.dead && S.rectDistance(x, y, b, b.wall ? 0 : INSET) <= radius && (!filter || filter(b)));

  /* danno ad area: sugli avversari di chi attacca (edifici compresi quando attacca l'attaccante) */
  S.area = (battle, source, x, y, radius, amount, opts = {}) => {
    const side = opts.side || (source ? source.side : 'attack');
    const targets = opts.targets || 'both';
    const hit = battle.units.filter(u => !u.dead && u.side !== side && hypot(u.x - x, u.y - y) <= radius && S.canHit(targets, u));
    for (const u of S.limitSplash(hit, x, y))
      battle.damage(u, amount * (u.kind === 'hero' && opts.heroMult != null ? opts.heroMult : 1), source, opts.kind || 'splash');
    if (side === 'attack' && opts.buildings !== false && targets !== 'air')
      for (const b of battle.buildings) {
        if (b.dead || b.hidden || S.rectDistance(x, y, b, b.wall ? 0 : INSET) > radius) continue;
        let value = amount;
        if (opts.wallMult && b.wall) value *= opts.wallMult;
        if (opts.preferMult && opts.prefer && S.matches(b, opts.prefer)) value *= opts.preferMult;
        battle.damage(b, value, source, opts.kind || 'splash');
      }
  };

  /* resistenza all'area delle squadre: un colpo ad area prende al massimo N membri della stessa squadra,
     scegliendo i più vicini al centro */
  S.limitSplash = (list, x, y) => {
    if (!list.some(u => u.state.squad?.resist)) return list;
    const count = new Map();
    return [...list].sort((a, b) => hypot(a.x - x, a.y - y) - hypot(b.x - x, b.y - y)).filter(u => {
      const squad = u.state.squad;
      if (!squad?.resist) return true;
      const n = (count.get(squad) || 0) + 1;
      count.set(squad, n);
      return n <= squad.resist;
    });
  };

  /* spinge un'unità lontano da un punto (le macchine d'assedio non si spostano) */
  S.push = (u, x, y, distance) => {
    const d = hypot(u.x - x, u.y - y);
    if (u.dead || u.kind === 'siege' || !(distance > 0) || d < 0.05) return;
    u.x += (u.x - x) / d * distance; u.y += (u.y - y) / d * distance;
    u.path = null; u.state.engaged = false;
  };

  /* terreno in fiamme: colpisce a terra gli avversari di "source"; più fiamme sovrapposte non si sommano
     opts: ramp (il danno cresce fino al massimo), wallMult (colpisce anche i muri, moltiplicato) */
  S.burnZone = (battle, source, x, y, radius, dps, duration, opts = {}) => {
    const side = source.side;
    battle.zones.push({kind: 'burn', x, y, radius, from: battle.time, until: battle.time + duration, step(b) {
      const power = opts.ramp ? dps * Math.min(1, 0.25 + (b.time - this.from) / (duration * 0.5)) : dps;
      const mark = (e, value) => { if (!e.burn || value > e.burn.dps) e.burn = {dps: value, source}; };
      for (const u of b.units) if (!u.dead && u.side !== side && !u.flying && hypot(u.x - x, u.y - y) <= radius) mark(u, power);
      if (side === 'attack') for (const v of b.buildings)
        if (!v.dead && !v.hidden && (!v.wall || opts.wallMult) && S.rectDistance(x, y, v, v.wall ? 0 : INSET) <= radius)
          mark(v, v.wall ? power * opts.wallMult : power);
    }});
  };
  S.hooks.step.push(battle => {
    for (const list of [battle.units, battle.buildings])
      for (const e of list) if (e.burn) { const burn = e.burn; e.burn = null; battle.damage(e, burn.dps * DT, burn.source, 'spell'); }
  });

  S.matches = (target, prefer) => {
    if (!prefer) return false;
    if (prefer === 'heroes') return target.type === 'unit' && target.kind === 'hero';
    if (target.type !== 'building') return false;
    if (prefer === 'wall') return target.wall;
    if (prefer === 'defense') return target.defense;
    if (prefer === 'resource') return target.resource;
    if (prefer === 'townhall') return target.code === 'TH';
    if (prefer === 'air-defense') return target.code === 'AD';
    return false;
  };

  S.Battle = Battle;
})(globalThis.CocSim || (globalThis.CocSim = {}));
