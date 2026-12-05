/* Pagina del simulatore: scelta delle unità, schieramento sulla mappa isometrica, riproduzione. */
(function () {
  'use strict';
  const S = CocSim, DB = SIM_DB, TW = 32, TH = 24, GRID = 44;
  const $ = id => document.getElementById(id);
  const canvas = $('map'), ctx = canvas.getContext('2d');

  const IT = {barbarian: 'Barbaro', archer: 'Arciere', giant: 'Gigante', goblin: 'Goblin', 'wall-breaker': 'Spaccamuro', balloon: 'Mongolfiera',
    wizard: 'Stregone', healer: 'Guaritrice', dragon: 'Drago', pekka: 'P.E.K.K.A', 'baby-dragon': 'Cucciolo di drago', miner: 'Minatore',
    'electro-dragon': 'Drago elettrico', yeti: 'Yeti', 'dragon-rider': 'Cavalcadraghi', 'electro-titan': 'Titano elettrico',
    'root-rider': 'Domaradici', thrower: 'Lanciatore', minion: 'Sgherro', 'hog-rider': 'Domatore di cinghiali', valkyrie: 'Valchiria',
    golem: 'Golem', witch: 'Strega', 'lava-hound': 'Mastino lavico', bowler: 'Bocciatore', 'ice-golem': 'Golem di ghiaccio',
    headhunter: 'Cacciatrice di teste', 'apprentice-warden': 'Apprendista custode', druid: 'Druido', furnace: 'Fornace',
    'ruin-witch': 'Strega delle rovine', 'meteor-golem': 'Golem meteoritico', 'barbarian-king': 'Re dei barbari',
    'archer-queen': 'Regina degli arcieri', 'grand-warden': 'Gran custode', 'royal-champion': 'Campionessa reale',
    'minion-prince': 'Principe degli sgherri', 'dragon-duke': 'Duca drago', 'lightning-spell': 'Fulmine', 'healing-spell': 'Cura',
    'rage-spell': 'Furia', 'jump-spell': 'Salto', 'freeze-spell': 'Gelo', 'clone-spell': 'Clonazione', 'invisibility-spell': 'Invisibilità',
    'recall-spell': 'Richiamo', 'revive-spell': 'Rianimazione', 'poison-spell': 'Veleno', 'earthquake-spell': 'Terremoto',
    'haste-spell': 'Rapidità', 'skeleton-spell': 'Scheletri', 'bat-spell': 'Pipistrelli', 'overgrowth-spell': 'Sovracrescita',
    'totem-spell': 'Totem', 'ice-block-spell': 'Blocco di ghiaccio', 'angry-spell': 'Ira', 'heroic-spell': 'Eroico'};
  const name = id => IT[id] || DB.troops[id]?.name || DB.siege[id]?.name || DB.heroes[id]?.name || DB.pets[id]?.name
    || DB.guardians[id]?.name || DB.equipment[id]?.name || DB.spells[id]?.name || S.SQUADS[id]?.name || id;

  const TABS = {Truppe: () => Object.keys(DB.troops).filter(k => !DB.troops[k].base),
    Super: () => Object.keys(DB.troops).filter(k => DB.troops[k].base), Incantesimi: () => Object.keys(DB.spells),
    Eroi: () => Object.keys(DB.heroes), Assedio: () => Object.keys(DB.siege), Squadre: () => Object.keys(S.SQUADS)};

  let layout = SIM_EXAMPLE, battle = null, tab = 'Truppe', selected = 'giant', playing = false, last = 0, carry = 0;
  let actions = [], pendingReplay = [], castle = [], cargo = [], gear = {}, pets = {}, cursor = null, shownActions = '';
  const view = {scale: 1, x: 0, y: 0};

  /* ---------- immagini ---------- */
  const images = new Map();
  const image = src => {
    if (!images.has(src)) { const i = new Image(); i.onload = () => redraw(); i.src = src; images.set(src, i); }
    const i = images.get(src);
    return i.complete && i.naturalWidth ? i : null;
  };
  const art = id => SIM_IMAGES.includes(id) ? image(`/sim/img/${id}.png`) : null;

  /* ---------- battaglia ---------- */
  const options = () => ({attackerTH: +$('ath').value, defenderTH: +$('dth').value,
    spellTowerMode: $('spellTower').value || undefined, craftedDefense: $('crafted').value || undefined,
    defenders: {castle: castle.map(id => ({id, count: 1})), guardian: $('guardian').value || undefined, noHeroes: !$('defHeroes').checked,
      townHallTroop: $('hallTroop').value || undefined}});

  function reset(keep) {
    battle = new S.Battle(layout, DB, options());
    playing = false; carry = 0; if (!keep) actions = []; pendingReplay = []; shownActions = '';
    $('play').textContent = '▶ Avvia';
    $('notes').textContent = [...battle.notes, battle.unsupported.size ? `Non simulati: ${[...battle.unsupported].join(', ')}` : '',
      'Simulatore non calibrato su attacchi veri: vedi sim/FIDELITY.md.'].filter(Boolean).join(' · ');
    refresh();
  }

  /* ogni comando viene registrato con il suo istante, per poterlo rigiocare identico */
  function command(c, record = true) {
    let ok = false;
    if (c.type === 'spell') ok = battle.cast(c.id, c.x, c.y);
    else if (c.type === 'hero') ok = battle.deployHero(c.id, c.x, c.y, {equipment: c.equipment, pet: c.pet});
    else if (c.type === 'siege') ok = battle.deploySiege(c.id, c.x, c.y, {cargo: c.cargo});
    else if (c.type === 'squad') ok = battle.deploySquad(c.id, c.x, c.y);
    else if (c.type === 'troop') ok = battle.deploy(c.id, c.x, c.y);
    else if (c.type === 'activate') ok = battle.activate(battle.units.find(u => u.id === c.unit));
    else if (c.type === 'redeploy') ok = battle.redeploy(c.index, c.x, c.y);
    if (ok && record) actions.push({...c, t: battle.time});
    return ok;
  }

  const say = (text, seconds = 3) => {
    const m = $('message'); m.hidden = !text; m.textContent = text;
    clearTimeout(say.timer); if (text) say.timer = setTimeout(() => m.hidden = true, seconds * 1000);
  };

  function deployAt(x, y) {
    const c = {id: selected, x, y};
    if (DB.spells[selected]) c.type = 'spell';
    else if (DB.heroes[selected]) {
      if (battle.units.some(u => u.side === 'attack' && u.spec.id === selected && u.deployedByPlayer)) return say('Questo eroe è già in campo.');
      Object.assign(c, {type: 'hero', equipment: gear[selected], pet: pets[selected] || undefined});
    } else if (DB.siege[selected]) Object.assign(c, {type: 'siege', cargo: cargo.map(id => ({id}))});
    else c.type = S.SQUADS[selected] ? 'squad' : 'troop';
    if (!command(c)) return say(c.type === 'spell' ? 'Non si può lanciare adesso.' : 'Zona rossa o battaglia finita.');
    if (!playing && !battle.over) toggle();
    refresh();
  }

  /* ---------- pannello ---------- */
  function buildPanel() {
    $('tabs').replaceChildren(...Object.keys(TABS).map(t => Object.assign(document.createElement('button'),
      {textContent: t, onclick: () => { tab = t; selected = TABS[t]()[0]; buildPanel(); redraw(); }, ariaPressed: String(t === tab)})));
    for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.textContent === tab);
    $('units').replaceChildren(...TABS[tab]().map(id => {
      const b = document.createElement('button');
      b.className = 'unit'; b.setAttribute('aria-pressed', id === selected); b.title = id;
      const icon = SIM_IMAGES.includes(id) ? id : S.SQUADS[id]?.troops[0][0];
      if (icon) b.append(Object.assign(document.createElement('img'), {src: `/sim/img/${icon}.png`, alt: ''}));
      b.append(Object.assign(document.createElement('span'), {textContent: name(id)}));
      const spec = DB.troops[id] || DB.spells[id] || S.SQUADS[id];
      if (spec?.housing) b.append(Object.assign(document.createElement('small'), {textContent: `posti ${spec.housing}`}));
      b.onclick = () => { selected = id; buildPanel(); redraw(); };
      return b;
    }));
    const config = $('config');
    config.replaceChildren();
    if (DB.siege[selected]) {
      config.append(Object.assign(document.createElement('h3'), {textContent: 'Truppe dentro la macchina'}));
      const row = Object.assign(document.createElement('div'), {className: 'row'});
      row.append(select([['', 'aggiungi…'], ...Object.keys(DB.troops).map(id => [id, name(id)])], '', v => { if (v) { cargo.push(v); buildPanel(); } }),
        ...cargo.map((id, i) => Object.assign(document.createElement('span'), {className: 'chip', textContent: `${name(id)} ✕`, onclick: () => { cargo.splice(i, 1); buildPanel(); }})));
      config.append(row);
    }
    if (!DB.heroes[selected]) return;
    const available = Object.values(DB.equipment).filter(e => e.hero === selected);
    gear[selected] = gear[selected] || [...(S.HYPOTHESIS.defaultGear[selected] || available.slice(0, 2).map(e => e.id))];
    config.append(Object.assign(document.createElement('h3'), {textContent: 'Equipaggiamento e famiglio'}));
    [0, 1].forEach(slot => {
      const row = Object.assign(document.createElement('div'), {className: 'row'});
      row.append(select(available.map(e => [e.id, `${name(e.id)}${e.active ? '' : ' (passivo)'}`]), gear[selected][slot], v => gear[selected][slot] = v));
      config.append(row);
    });
    const row = Object.assign(document.createElement('div'), {className: 'row'});
    row.append(select([['', 'nessun famiglio'], ...Object.keys(DB.pets).map(p => [p, name(p)])], pets[selected] || '', v => pets[selected] = v));
    config.append(row);
  }
  function select(entries, value, change) {
    const s = document.createElement('select');
    s.append(...entries.map(([v, text]) => Object.assign(document.createElement('option'), {value: v, textContent: text})));
    s.value = value; s.onchange = () => change(s.value);
    return s;
  }
  const fill = (el, entries, value) => { el.replaceChildren(...entries.map(([v, text]) => Object.assign(document.createElement('option'), {value: v, textContent: text}))); el.value = value; };

  function buildCastle() {
    $('castleList').replaceChildren(...castle.map((id, i) => Object.assign(document.createElement('span'),
      {className: 'chip', textContent: `${name(id)} ✕`, onclick: () => { castle.splice(i, 1); buildCastle(); reset(); }})));
  }

  /* abilità degli eroi, carichi delle macchine, unità richiamate */
  function buildActions() {
    const list = [];
    for (const u of battle.units) {
      if (u.dead || u.side !== 'attack') continue;
      if (u.kind === 'hero' && !u.state.used) list.push([`Abilità: ${name(u.spec.id)}`, {type: 'activate', unit: u.id}]);
      if (u.kind === 'siege') list.push([`Libera: ${name(u.spec.id)}`, {type: 'activate', unit: u.id}]);
    }
    (battle.reserve || []).forEach((u, i) => list.push([`Rimetti in campo: ${name(u.spec.id)}`, {type: 'redeploy', index: i}]));
    const key = list.map(a => a[0]).join('|');
    if (key === shownActions) return;
    shownActions = key;
    $('actions').replaceChildren(...list.map(([text, c]) => Object.assign(document.createElement('button'), {textContent: text, onclick: () => {
      if (c.type === 'redeploy') { if (!cursor) return say('Passa prima sul punto della mappa.'); command({...c, x: cursor[0], y: cursor[1]}); }
      else command(c);
      refresh();
    }})));
  }

  /* ---------- disegno ---------- */
  const project = (u, v) => [(u - v) * TW / 2, (u + v) * TH / 2];
  const path = points => { ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.closePath(); };
  const diamond = (u, v, w) => [project(u, v), project(u + w, v), project(u + w, v + w), project(u, v + w)];
  const disc = (x, y, r, fill, stroke) => {
    const [px, py] = project(x, y);
    ctx.beginPath(); ctx.ellipse(px, py, r * TW / Math.SQRT2, r * TH / Math.SQRT2, 0, 0, 7);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  };
  const bar = (px, py, w, share, colour) => {
    ctx.fillStyle = '#000a'; ctx.fillRect(px - w / 2, py, w, 4);
    ctx.fillStyle = colour; ctx.fillRect(px - w / 2, py, w * Math.max(0, share), 4);
  };
  const ZONES = {rage: '170,70,255', heal: '255,215,80', haste: '255,80,180', jump: '90,220,90', heroic: '255,150,40', poison: '255,110,0',
    invisibility: '180,200,255', clone: '80,220,255', angry: '255,60,60', tornado: '200,200,200', aura: '255,230,120', burn: '255,90,20'};

  function drawBuilding(b) {
    const [cx, cy] = project(b.x, b.y);
    const key = b.variant && ICON_SCALE[`${b.code}_${b.variant}`] ? `${b.code}_${b.variant}` : b.code;
    const img = image(`/icons/${key}.png`);
    ctx.globalAlpha = b.hidden ? .45 : b.mod?.invisible ? .4 : 1;
    if (img && ICON_SCALE[key]) {
      const w = b.size * TW * ICON_SCALE[key], h = w * img.height / img.width;
      ctx.drawImage(img, cx - w / 2, cy + Math.min(w * .375, h / 2) - h, w, h);
    } else { ctx.fillStyle = '#bbb'; path(diamond(b.left + .2, b.top + .2, b.size - .4)); ctx.fill(); }
    ctx.globalAlpha = 1;
    if (b.mod?.frozen) disc(b.x, b.y, b.size / 2, 'rgba(120,220,255,.35)');
    if (b.hp < b.max) bar(cx, cy - b.size * TH * .75, b.size * TW * .5, b.hp / b.max, b.wall ? '#c9c9c9' : '#ffb02e');
  }

  function drawUnit(u) {
    const [px, py] = project(u.x, u.y), up = u.flying ? 34 : 0;
    const size = u.kind === 'hero' ? 30 : u.kind === 'siege' ? 36 : Math.min(40, 14 + Math.sqrt(u.housing) * 4.2);
    const colour = u.side === 'attack' ? '#4aa3ff' : '#ff4d4d';
    ctx.beginPath(); ctx.ellipse(px, py, size * .34, size * .2, 0, 0, 7); ctx.fillStyle = '#0005'; ctx.fill();
    ctx.strokeStyle = colour; ctx.lineWidth = u.kind === 'hero' ? 2.5 : 1.2; ctx.stroke();
    ctx.globalAlpha = u.mod.invisible || (u.tunnels && u.moving) ? .35 : 1;
    const img = art(u.spec.id) || (u.parent && art(u.parent.spec.id));
    const w = img && !art(u.spec.id) ? size * .65 : size;
    if (img) { const h = w * img.height / img.width; ctx.drawImage(img, px - w / 2, py - h * .85 - up, w, h); }
    else { ctx.beginPath(); ctx.arc(px, py - 6 - up, size * .22, 0, 7); ctx.fillStyle = u.side === 'attack' ? '#cfe4ff' : '#ffc7c7'; ctx.fill(); ctx.strokeStyle = '#0008'; ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (u.mod.frozen) disc(u.x, u.y, .5, 'rgba(120,220,255,.5)');
    if (u.mod.untouchable) disc(u.x, u.y, .6, null, '#ffe27a');
    if (u.hp < u.max) bar(px, py - size - up, Math.max(14, size * .8), u.hp / u.max, colour);
  }

  function drawEffect(e) {
    if (e.kind === 'shot' || e.kind === 'beam') {
      const a = project(e.x, e.y), b = project(e.tx, e.ty);
      ctx.beginPath(); ctx.moveTo(a[0], a[1] - 18); ctx.lineTo(b[0], b[1] - (e.air ? 34 : 8));
      ctx.strokeStyle = e.kind === 'beam' ? '#ff5a1f' : e.friendly ? '#ffffffaa' : '#ffd36a'; ctx.lineWidth = e.kind === 'beam' ? 3 : 1.5; ctx.stroke();
    } else if (['splash', 'blast', 'trap', 'bolt', 'quake', 'freeze', 'heal', 'ability', 'cast', 'overgrowth', 'gust'].includes(e.kind)) {
      const c = {freeze: '120,220,255', heal: '90,255,140', bolt: '140,180,255', quake: '170,120,60', cast: '255,255,255', ability: '255,230,90', overgrowth: '60,170,60', gust: '220,240,255'}[e.kind] || '255,150,40';
      disc(e.x, e.y, e.kind === 'gust' ? 3 : e.r || .6, `rgba(${c},.22)`, `rgba(${c},.8)`);
    }
  }

  function draw() {
    const ratio = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale * ratio, 0, 0, view.scale * ratio, view.x * ratio, view.y * ratio);
    ctx.fillStyle = '#3f6b27'; path(diamond(-3, -3, GRID + 6)); ctx.fill();
    for (let v = 0; v < GRID; v++) for (let u = 0; u < GRID; u++) { ctx.fillStyle = (u + v) % 2 ? '#6aa23c' : '#74ad43'; path(diamond(u, v, 1.02)); ctx.fill(); }
    // zona rossa quando si sta per schierare
    if (!DB.spells[selected]) {
      ctx.fillStyle = 'rgba(255,40,40,.14)';
      for (const b of battle.buildings) if (!b.dead && !b.wall) { path(diamond(b.left - 1, b.top - 1, b.size + 2)); ctx.fill(); }
    }
    for (const r of battle.rubble) { ctx.fillStyle = r.used ? '#59613a' : '#6d5a3a'; path(diamond(r.x - r.size / 2 + .3, r.y - r.size / 2 + .3, r.size - .6)); ctx.fill(); }
    for (const z of battle.zones) { const c = ZONES[z.kind]; if (c) disc(z.x, z.y, z.radius, `rgba(${c},.13)`, `rgba(${c},.6)`); }
    if ($('traps').getAttribute('aria-pressed') === 'true')
      for (const t of battle.traps) if (t.armed) {
        const img = image(`/icons/${t.code}.png`), [cx, cy] = project(t.x, t.y);
        if (img && ICON_SCALE[t.code]) { const tw = t.spec.size * TW * ICON_SCALE[t.code], th = tw * img.height / img.width; ctx.globalAlpha = .65; ctx.drawImage(img, cx - tw / 2, cy + Math.min(tw * .375, th / 2) - th, tw, th); ctx.globalAlpha = 1; }
      }
    // tutto ciò che sta sul terreno, da dietro in avanti
    const things = [...(battle.decor || []).map(d => ({k: d.x + d.y, f: () => drawBuilding({...d, hp: 1, max: 1})})),
      ...battle.buildings.filter(b => !b.dead).map(b => ({k: b.x + b.y + (b.wall ? 0 : b.size * .45), f: () => drawBuilding(b)})),
      ...battle.units.filter(u => !u.dead && !u.flying).map(u => ({k: u.x + u.y + .4, f: () => drawUnit(u)}))];
    things.sort((a, b) => a.k - b.k).forEach(t => t.f());
    for (const u of battle.units) if (!u.dead && u.flying) drawUnit(u);
    battle.effects.forEach(drawEffect);
    if (cursor && DB.spells[selected]) { const spec = DB.spells[selected]; disc(cursor[0], cursor[1], S.levelRow(spec, battle.attackerTH).radius || spec.radius || 4, null, '#ffffffcc'); }
  }
  let queued = false;
  function redraw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } }

  function refresh() {
    $('percent').textContent = `${battle.destruction}%`;
    $('stars').textContent = '★'.repeat(battle.stars) + '☆'.repeat(3 - battle.stars);
    const left = Math.max(0, Math.ceil(180 - battle.time));
    $('clock').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    buildActions(); redraw();
  }

  /* ---------- tempo ---------- */
  function toggle() {
    playing = !playing && !battle.over;
    $('play').textContent = playing ? '❚❚ Pausa' : '▶ Avvia';
    if (playing) { last = performance.now(); requestAnimationFrame(loop); }
  }
  function loop(now) {
    if (!playing) return;
    carry += Math.min(.25, (now - last) / 1000) * +$('speed').value; last = now;
    while (carry >= S.DT && !battle.over) {
      while (pendingReplay.length && pendingReplay[0].t <= battle.time + 1e-9) command(pendingReplay.shift(), false);
      battle.step(); carry -= S.DT;
    }
    refresh();
    if (battle.over) { playing = false; $('play').textContent = '▶ Avvia'; say(`Fine: ${battle.stars} stelle, ${battle.destruction}%`, 8); return; }
    requestAnimationFrame(loop);
  }

  /* ---------- mappa: schierare, spostare, zoom ---------- */
  function fit() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    view.scale = Math.min(w / ((GRID + 7) * TW), h / ((GRID + 7) * TH + 40));
    view.x = w / 2; view.y = (h - GRID * TH * view.scale) / 2 + 8; redraw();
  }
  const cell = e => {
    const r = canvas.getBoundingClientRect();
    const a = (e.clientX - r.left - view.x) / view.scale / (TW / 2), b = (e.clientY - r.top - view.y) / view.scale / (TH / 2);
    return [(a + b) / 2, (b - a) / 2];
  };
  let drag = null, repeat = null;
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    cursor = cell(e);
    if (e.button !== 0) { drag = [e.clientX, e.clientY]; return; }
    deployAt(...cursor);
    // tenendo premuto si schiera una truppa ogni 0,15 s
    if (DB.troops[selected]) repeat = setInterval(() => cursor && deployAt(...cursor), 150);
  });
  canvas.addEventListener('pointermove', e => {
    cursor = cell(e);
    if (drag) { view.x += e.clientX - drag[0]; view.y += e.clientY - drag[1]; drag = [e.clientX, e.clientY]; }
    redraw();
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { drag = null; clearInterval(repeat); repeat = null; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const next = Math.min(4, Math.max(.2, view.scale * Math.exp(-e.deltaY * .0016))), k = next / view.scale;
    view.x = px - (px - view.x) * k; view.y = py - (py - view.y) * k; view.scale = next; redraw();
  }, {passive: false});

  /* ---------- comandi ---------- */
  $('play').onclick = toggle;
  $('reset').onclick = () => reset();
  $('replay').onclick = () => {
    if (!actions.length) return say('Nessun attacco da rigiocare.');
    const saved = actions.slice();
    reset(true); pendingReplay = saved.map(a => ({...a})); toggle();
  };
  $('traps').onclick = () => { $('traps').setAttribute('aria-pressed', $('traps').getAttribute('aria-pressed') !== 'true'); redraw(); };
  $('example').onclick = () => { layout = SIM_EXAMPLE; reset(); };
  $('load').onclick = () => $('file').click();
  $('file').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    say('Riconoscimento dello screenshot…', 60);
    try {
      const response = await fetch('/detect', {method: 'POST', body: file});
      const result = await response.json();
      if (!response.ok || !result.quad) throw new Error(result.error || 'nessun villaggio in questa immagine');
      layout = {objects: result.objects}; reset(); say('Villaggio caricato.');
    } catch (err) { say(`Non riuscito: ${err.message}`, 8); }
  };

  const halls = Array.from({length: 12}, (_, i) => [String(19 - i), `TH${19 - i}`]);
  fill($('ath'), halls, '19'); fill($('dth'), halls, '19');
  fill($('castleUnit'), Object.keys(DB.troops).map(id => [id, name(id)]), 'dragon');
  fill($('guardian'), [['', 'quello riconosciuto'], ...Object.keys(DB.guardians).map(id => [id, name(id)])], '');
  fill($('hallTroop'), [['', 'predefinito (barbari al TH19)'], ['archer', 'arcieri'], ['wizard', 'stregoni'], ['barbarian', 'barbari'], ['none', 'nessuno']], '');
  fill($('spellTower'), [['', 'predefinita'], ['rage', 'furia'], ['poison', 'veleno'], ['invisibility', 'invisibilità'], ['earthquake', 'terremoto']], '');
  fill($('crafted'), [['', 'predefinita'], ...Object.values(DB.crafted).map(c => [c.id, c.name])], '');
  $('castleAdd').onclick = () => { castle.push($('castleUnit').value); buildCastle(); reset(); };
  for (const id of ['ath', 'dth', 'guardian', 'spellTower', 'crafted', 'hallTroop', 'defHeroes']) $(id).onchange = () => reset();
  addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); toggle(); } });
  addEventListener('resize', fit);

  window.SIM_PAGE = {get battle() { return battle; }, deployAt, command, toggle, select: id => { selected = id; buildPanel(); redraw(); }, project, view};
  buildPanel(); buildCastle(); reset(); fit();
})();
