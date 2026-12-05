/* Scelta dei bersagli, percorsi e movimento delle unità. */
(function (S) {
  'use strict';
  const {DT, EDGE, INSET} = S;
  const hypot = Math.hypot;

  class Heap {
    constructor() { this.a = []; }
    push(cost, node) {
      const a = this.a; let i = a.length; a.push([cost, node]);
      while (i) { const p = (i - 1) >> 1; if (a[p][0] <= cost) break; a[i] = a[p]; i = p; }
      a[i] = [cost, node];
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= a.length) break;
          if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++;
          if (a[c][0] >= last[0]) break;
          a[i] = a[c]; i = c;
        }
        a[i] = last;
      }
      return top;
    }
    get size() { return this.a.length; }
  }

  /* le zone di salto ed Eroico aprono i muri per tutte le unità di terra dello schieramento attaccante */
  S.openWall = (battle, wall) => battle.zones.some(z => z.opensWalls && hypot(z.x - wall.x, z.y - wall.y) <= z.radius);
  S.canJump = u => u.flying || u.jumps || u.tunnels || u.mod.jump || u.side === 'defense';

  /* un edificio si può prendere di mira */
  S.targetable = b => !b.dead && !b.hidden && !(b.mod && (b.mod.invisible || b.mod.untouchable));

  S.validTarget = (u, t) => {
    if (!t || t.dead) return false;
    if (t.type === 'building') return u.side === 'attack' && S.targetable(t);
    if (t.side === u.side || !S.canHit(u.targets, t)) return false;
    // chi punta gli eroi va anche verso quelli in difesa ancora fermi (si svegliano quando arriva)
    return S.exposed(t) || !!(u.spec.preferHeroes && t.kind === 'hero' && t.state.asleep);
  };

  const nearest = (u, list) => {
    let best = null, d = Infinity;
    for (const t of list) { const v = S.reach(u.x, u.y, t); if (v < d) { d = v; best = t; } }
    return best;
  };

  /* i bersagli ammessi per un attaccante, rispettando la preferenza (se non resta nulla di preferito, tutto) */
  S.buildingTargets = (battle, u) => {
    const alive = battle.buildings.filter(b => !b.wall && S.targetable(b));
    if (u.mod.angry) { const d = alive.filter(b => b.defense); return d.length ? d : alive; }
    let prefer = u.prefer;
    if (u.spec.preferName === 'Air Defense') prefer = 'air-defense';
    if (!prefer || prefer === 'heroes' || prefer === 'rubble') return alive;
    if (prefer === 'wall') {
      const walls = battle.buildings.filter(b => b.wall && !b.dead);
      return walls.length ? walls : alive;
    }
    const wanted = alive.filter(b => S.matches(b, prefer));
    return wanted.length ? wanted : alive;
  };

  /* sceglie bersaglio (e percorso) per un'unità che attacca */
  S.chooseTarget = (battle, u) => {
    u.target = null; u.path = null; u.seen = battle.wallVersion;
    const foes = battle.units.filter(v => S.validTarget(u, v));
    if (u.side === 'defense') {
      u.target = nearest(u, foes.filter(v => !u.state.leash || hypot(v.x - u.state.homeX, v.y - u.state.homeY) <= u.state.leash));
      return u.target;
    }
    // chi punta gli eroi li cerca in tutta la mappa
    if (u.spec.preferHeroes && !u.mod.angry) {
      const heroes = foes.filter(v => v.kind === 'hero');
      if (heroes.length) { u.target = nearest(u, heroes); return u.target; }
    }
    // chi non ha preferenze ingaggia i difensori vicini
    const picky = u.mod.angry || (u.prefer && u.prefer !== 'heroes' && u.prefer !== 'rubble');
    if (!picky) {
      const close = foes.filter(v => hypot(v.x - u.x, v.y - u.y) <= Math.max(S.CONST.engageRadius, u.range));
      if (close.length) { u.target = nearest(u, close); return u.target; }
    }
    const list = S.buildingTargets(battle, u);
    if (!list.length) { u.target = nearest(u, foes); return u.target; }
    if (u.flying || u.tunnels) { u.target = nearest(u, list); return u.target; }
    let near;
    if (list[0].wall) {
      // spaccamuro: tra i muri vicini quello che protegge qualcosa (più vicino a un edificio)
      const inner = battle.buildings.filter(b => !b.wall && !b.dead);
      const guard = w => Math.min(1e9, ...inner.map(b => hypot(b.x - w.x, b.y - w.y)));
      const close = [...list].sort((a, b) => S.reach(u.x, u.y, a) - S.reach(u.x, u.y, b)).slice(0, 8);
      near = [close.reduce((best, w) => S.reach(u.x, u.y, w) + guard(w) < S.reach(u.x, u.y, best) + guard(best) ? w : best)];
    } else near = [...list].sort((a, b) => S.reach(u.x, u.y, a) - S.reach(u.x, u.y, b)).slice(0, S.CONST.candidates);
    const found = S.route(battle, u, near);
    if (found) { u.target = found.target; u.path = found.path; } else u.target = near[0];
    return u.target;
  };

  /* Dijkstra dall'unità fino alla prima cella da cui si può colpire uno dei bersagli.
     I muri si attraversano pagando il tempo per abbatterli, tradotto in strada. */
  S.route = (battle, u, targets) => {
    const {RES, SIDE, wallAt, solid} = battle;
    const reach = Math.max(u.range, 0.35);
    const goal = new Map();
    for (const b of targets) {
      const lo = v => Math.max(0, Math.floor((v + EDGE - reach) * RES));
      const hi = v => Math.min(SIDE - 1, Math.ceil((v + EDGE + reach) * RES));
      for (let j = lo(b.top); j <= hi(b.top + b.size); j++)
        for (let i = lo(b.left); i <= hi(b.left + b.size); i++) {
          const n = j * SIDE + i, px = (i + 0.5) / RES - EDGE, py = (j + 0.5) / RES - EDGE;
          if (!goal.has(n) && S.rectDistance(px, py, b, b.wall ? 0 : INSET) <= reach && (!solid[n] || reach < 0.8)) goal.set(n, b);
        }
    }
    const clamp = v => Math.min(SIDE - 1, Math.max(0, Math.floor((v + EDGE) * RES)));
    const start = clamp(u.y) * SIDE + clamp(u.x);
    const cost = new Float64Array(SIDE * SIDE).fill(Infinity), prev = new Int32Array(SIDE * SIDE).fill(-1);
    const heap = new Heap();
    cost[start] = 0; heap.push(0, start);
    const jumps = S.canJump(u);
    const wallDps = u.state.wallDps || Math.max(1, (u.hit / u.every) * (u.prefer === 'wall' ? u.spec.preferMult || 1 : 1));
    const open = new Map();
    const passable = w => { let v = open.get(w); if (v === undefined) { v = jumps || S.openWall(battle, w); open.set(w, v); } return v; };
    while (heap.size) {
      const [c, n] = heap.pop();
      if (c > cost[n]) continue;
      const target = goal.get(n);
      if (target) {
        const path = [];
        for (let m = n; m !== start && m >= 0; m = prev[m])
          path.push([(m % SIDE + 0.5) / RES - EDGE, (Math.floor(m / SIDE) + 0.5) / RES - EDGE, m]);
        path.reverse();
        return {target, path};
      }
      const i = n % SIDE, j = (n - i) / SIDE;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= SIDE || b >= SIDE) continue;
          const m = b * SIDE + a;
          if (solid[m] && !u.tunnels && !goal.has(m)) continue;
          if (di && dj && !u.tunnels && (solid[j * SIDE + a] || solid[b * SIDE + i])) continue;
          // una diagonale non può passare tra due muri che si toccano d'angolo
          if (di && dj && wallAt[j * SIDE + a] && wallAt[b * SIDE + i] && !passable(wallAt[j * SIDE + a])) continue;
          let step = (di && dj ? Math.SQRT2 : 1) / RES;
          const wall = wallAt[m];
          if (wall && wall !== wallAt[n] && !passable(wall)) step += (wall.hp / wallDps) * Math.max(0.5, u.speed);
          if (c + step < cost[m]) { cost[m] = c + step; prev[m] = n; heap.push(c + step, m); }
        }
    }
    return null;
  };

  /* il muro che sbarra la strada nel prossimo tratto, se c'è */
  S.blocker = (battle, u) => {
    if (S.canJump(u) || !u.target) return null;
    const reach = Math.max(u.range, 0.6);
    const check = w => w && !w.dead && !S.openWall(battle, w) && S.rectDistance(u.x, u.y, w, 0) <= reach;
    if (u.path && u.path.length) {
      for (const p of u.path.slice(0, 2)) { const w = battle.wallAt[p[2]]; if (check(w)) return w; }
      return null;
    }
    const d = hypot(u.target.x - u.x, u.target.y - u.y);
    if (d < 1e-6) return null;
    const {RES, SIDE} = battle, step = Math.min(0.6, d);
    const i = Math.floor((u.x + (u.target.x - u.x) / d * step + EDGE) * RES);
    const j = Math.floor((u.y + (u.target.y - u.y) / d * step + EDGE) * RES);
    const w = i >= 0 && j >= 0 && i < SIDE && j < SIDE ? battle.wallAt[j * SIDE + i] : null;
    return check(w) ? w : null;
  };

  S.moveSpeed = u => (u.speed + u.mod.speed) * u.mod.move;

  /* un passo verso il bersaglio (o verso un punto), seguendo il percorso se c'è */
  S.advance = (battle, u, point) => {
    let left = S.moveSpeed(u) * DT;
    if (left <= 0) return;
    u.moving = true;
    while (left > 1e-9) {
      let next = !point && u.path && u.path.length ? u.path[0] : null;
      if (!next) {
        if (point) next = point;
        else if (u.target.type === 'building') {
          const t = u.target;
          next = [Math.min(Math.max(u.x, t.left + INSET), t.left + t.size - INSET),
                  Math.min(Math.max(u.y, t.top + INSET), t.top + t.size - INSET)];
        } else next = [u.target.x, u.target.y];
      }
      const d = hypot(next[0] - u.x, next[1] - u.y);
      if (d <= left) {
        u.x = next[0]; u.y = next[1]; left -= d;
        if (!point && u.path && u.path.length && next === u.path[0]) u.path.shift(); else break;
      } else { u.x += (next[0] - u.x) / d * left; u.y += (next[1] - u.y) / d * left; left = 0; }
    }
  };
})(globalThis.CocSim);
