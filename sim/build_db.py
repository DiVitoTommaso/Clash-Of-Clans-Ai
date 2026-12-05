"""Fonde le fonti in sim/db.js, il database usato dal motore.   python -E sim/build_db.py

Fonti, dalla più autorevole:
  official  sim/official.json: numeri e regole dalle note di rilascio di Supercell (TH19, unità recenti)
  wiki      sim/wiki.json: valori letti a mano dal wiki della comunità
  pkg       sim/raw/: clash-of-clans-data (MIT, dal wiki), 6/11/2026: statistiche per livello
  king      sim/raw/static_data_2026_11.json: ClashKingAssets, 17/11/2026: livelli fino al TH19 (vita e danni
            prevalgono su pkg), velocità, portate e cadenze precise
  game      sim/cocguide/: file di gioco pubblicati da coc.guide, 25/11/2024: parametri di comportamento
Distanze in celle, tempi in secondi.
"""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW, GUIDE = HERE / 'raw', HERE / 'cocguide'
missing = []


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def pkg(folder):
    return {f.stem: read(f) for f in sorted((RAW / folder).glob('*.json'))}


G = {name: read(GUIDE / f'{name}.json') for name in
     ('characters', 'buildings', 'projectiles', 'traps', 'spells', 'special_abilities', 'heroes', 'pets')}
KING = read(RAW / 'static_data_2026_11.json')    # ClashKingAssets, 17/11/2026: comprende il TH19
OFFICIAL = read(HERE / 'official.json')
WIKI = read(HERE / 'wiki.json')


def top(value):
    return value[-1] if isinstance(value, list) and value else value


def at(entry, key, index):
    """Valore di un campo dei file di gioco al livello indicato (le liste sono per livello)."""
    v = entry.get(key)
    if isinstance(v, list):
        return v[min(index, len(v) - 1)] if v else None
    return v


def clean(d):
    return {k: v for k, v in d.items() if v not in (None, '', False)}


def seconds(text):
    """"6.5s" -> 6.5, "+22%" -> 22, "6 tiles" -> 6."""
    if isinstance(text, str):
        m = re.search(r'-?\d+(\.\d+)?', text)
        return float(m[0]) if m else None
    return text


# ---------------------------------------------------------------- comportamento dai file di gioco

def projectile_speed(name):
    p = G['projectiles'].get(name or '')
    return top(p.get('Speed')) / 100 if p and top(p.get('Speed')) else None


def spell_params(name):
    s = G['spells'].get(name or '')
    if not s:
        return None
    get = lambda k: top(s.get(k))
    ms = lambda k: get(k) / 1000 if get(k) else None
    return clean({
        'radius': (get('Radius') or 0) / 100, 'hits': get('NumberOfHits'), 'between': ms('TimeBetweenHitsMS'),
        'deploy': ms('DeployTimeMS'), 'charge': ms('ChargingTimeMS'), 'hitDelay': ms('HitTimeMS'),
        'damage': get('Damage'), 'freeze': ms('FreezeTimeMS'), 'boost': ms('BoostTimeMS'),
        'heroPercent': get('HeroDamageMultiplier'), 'poisonDps': get('PoisonDPS'),
        'hpPermil': get('ExtraHealthPermil'), 'hpMax': get('ExtraHealthMax'), 'shield': get('ShieldProtectionPercent'),
        'shieldTime': ms('ShieldTime'), 'summon': get('SummonTroop'), 'spawnTime': ms('SpawnDuration'),
        'immuneWalls': get('ImmunityWalls'), 'immuneStorages': get('ImmunityStorages'), 'immuneTh': get('ImmunityTH_CC'),
        'immuneBuildings': get('ImmunityOtherBuildings'), 'immuneUnits': get('ImmunityOtherCharacters'),
    })


def ability(name):
    a = G['special_abilities'].get(name)
    if not a:
        return None
    get = lambda k: top(a.get(k))
    return clean({
        'name': name, 'duration': get('DeactivateAfterTime') / 1000 if (get('DeactivateAfterTime') or 0) > 0 else None,
        'manual': get('ActiveAfterPlayerInput'), 'onDeath': get('SimulatePlayerInputOnDeath'),
        'invisible': get('IsInvisible'), 'shield': get('ShieldProtectionPercent'), 'speed': (get('Speed') or 0) / 100,
        'every': (get('AttackSpeed') or 0) / 1000, 'spell': spell_params(get('SelfSpell')),
        'range': (get('AttackRange') or 0) / 100, 'cooldown': (get('ActivationCooldown') or 0) / 1000,
    })


def behaviour(c, index=None):
    """Parametri di comportamento di un personaggio dei file di gioco."""
    i = 99 if index is None else index
    get = lambda k: at(c, k, i)
    sec = lambda k: get(k) / 1000 if get(k) else None
    cell = lambda k: get(k) / 100 if get(k) else None
    out = {
        'speed': (get('Speed') or 0) / 100, 'range': (get('AttackRange') or 0) / 100, 'every': (get('AttackSpeed') or 1000) / 1000,
        'newTargetDelay': sec('NewTargetAttackDelay'), 'flying': get('IsFlying'), 'jumps': get('IsJumper'),
        'tunnels': get('IsUnderground'), 'splash': cell('DamageRadius'), 'attacks': get('AttackCount'),
        'moveWhileAttacking': get('CanAttackWhileMoving'), 'projectile': projectile_speed(get('Projectile')),
        'preferMult': get('PreferedTargetDamageMod'), 'preferHeroes': get('PreferHeroes'),
        'prefer': {'Defense': 'defense', 'Resource': 'resource', 'Wall': 'wall'}.get(get('PreferedTargetBuildingClass')),
        'preferName': get('PreferedTargetBuilding'), 'noHeal': get('ImmuneToHealing'),
        'healerWeight': get('HealerWeight'),
    }
    if get('ChainAttackDistance'):
        out['chain'] = {'range': cell('ChainAttackDistance'), 'falloff': (get('ChainAttackDamageReductionPercent') or 0) / 100,
                        'delay': sec('ChainAttackDelay') or .128}
    if get('ProjectileBounces'):
        out['bounce'] = {'count': get('ProjectileBounces'), 'distance': cell('ChainShootingDistance') or 3}
    if get('PenetratingProjectile'):
        out['pierce'] = {'extra': cell('PenetratingExtraRange') or 0, 'radius': cell('PenetratingRadius') or .3}
    if get('BurstCount'):
        out['burst'] = {'count': get('BurstCount'), 'delay': sec('BurstDelay') or .128}
    if get('Lv2SwitchTime'):
        out['ramp'] = [get('Lv2SwitchTime') / 1000, get('Lv3SwitchTime') / 1000]
    if get('FrostOnHitPercent'):
        out['frost'] = {'percent': get('FrostOnHitPercent'), 'time': sec('FrostOnHitTime')}
    if get('DieDamageRadius'):
        out['deathRadius'], out['deathDelay'] = cell('DieDamageRadius'), sec('DieDamageDelay') or 0
    if get('SummonTroop'):
        out['summon'] = {'id': get('SummonTroop'), 'count': get('SummonTroopCount') or 1, 'every': sec('SummonCooldown'),
                         'limit': get('SummonLimit'), 'distance': cell('SecondarySpawnDist') or 1.5}
    if get('SecondaryTroop'):
        out['split'] = {'id': get('SecondaryTroop'), 'count': get('SecondaryTroopCnt') or 1,
                        'distance': cell('SecondarySpawnDist') or 1}
    if get('AuraSpell'):
        out['aura'] = {'id': get('AuraSpell'), **(spell_params(get('AuraSpell')) or {})}
    if get('LoseHpPerTick'):
        out['decay'] = {'hp': get('LoseHpPerTick'), 'every': (get('LoseHpInterval') or 1000) / 1000}
    if get('Damage2'):
        out['damage2'], out['damage2Radius'] = get('Damage2'), cell('Damage2Radius')
    names = get('SpecialAbilities')
    if names:
        out['abilities'] = [a for a in (ability(n) for n in names.split(';')) if a]
    return clean(out)


# ---------------------------------------------------------------- statistiche per livello

def levels(data, gate=None, skip_supercharge=True):
    """Livelli con il Municipio minimo; statistiche "normal" in primo piano, le altre per nome."""
    out = []
    for l in data.get('levels') or []:
        if skip_supercharge and l.get('supercharge'):
            continue
        th = l.get('townHallRequired') or l.get('townHallLevelRequired')
        if gate:
            key, table = gate
            th = table.get(l.get(key), th)
        row = {'level': l['level'], 'th': th or 1, 'hp': l.get('hitpoints')}
        for key, value in (l.get('stats') or {}).items():
            if not isinstance(value, dict):
                continue
            if key == 'normal':
                row.update(value)
            else:
                row[key] = value
        for key, value in l.items():
            if key in ('level', 'townHallRequired', 'hitpoints', 'stats', 'images', 'xpGained', 'supercharge') or 'Cost' in key \
                    or 'Time' in key or 'Resource' in key or key.endswith('Required') or key.endswith('Ore'):
                continue
            row[key] = value
        out.append(row)
    return out


def gates(path, key='townHallRequired'):
    return {l['level']: l.get(key) for l in read(RAW / f'{path}.json')['levels']}


HALL_GATE = ('heroHallLevelRequired', gates('army-buildings/hero-hall'))
PET_GATE = ('petHouseLevelRequired', gates('army-buildings/pet-house'))
SMITH_GATE = ('blacksmithLevelRequired', gates('army-buildings/blacksmith'))
TARGETS = {'both': 'both', 'ground': 'ground', 'air': 'air'}
PREFER = {'defenses': 'defense', 'defense': 'defense', 'resources': 'resource', 'walls': 'wall', 'heroes': 'heroes',
          'rubble': 'rubble', 'walls (damage x4)': 'wall'}

# slug del pacchetto -> nome nei file di gioco
TROOPS = {'barbarian': 'Barbarian', 'archer': 'Archer', 'giant': 'Giant', 'goblin': 'Goblin', 'wall-breaker': 'Wall Breaker',
          'balloon': 'Balloon', 'wizard': 'Wizard', 'healer': 'Healer', 'dragon': 'Dragon', 'pekka': 'PEKKA',
          'baby-dragon': 'BabyDragon', 'miner': 'Miner', 'electro-dragon': 'Electro Dragon', 'yeti': 'Yeti',
          'dragon-rider': 'Dragon Rider', 'electro-titan': 'Electro Titan', 'root-rider': 'Root Rider', 'thrower': 'Thrower',
          'meteor-golem': None, 'minion': 'Gargoyle', 'hog-rider': 'Boar Rider', 'valkyrie': 'Warrior Girl', 'golem': 'Golem',
          'witch': 'Warlock', 'lava-hound': 'AirDefenceSeeker', 'bowler': 'Bowler', 'ice-golem': 'Ice Golem',
          'headhunter': 'Headhunter', 'apprentice-warden': 'Apprentice Warden', 'druid': 'Druid_Healer', 'furnace': None,
          'ruin-witch': None}
SUPERS = {'barbarian': 'EliteBarbarian', 'archer': 'EliteArcher', 'giant': 'EliteGiant', 'goblin': 'EliteGoblin',
          'wall-breaker': 'EliteWallBreaker', 'balloon': 'HastyBalloon', 'wizard': 'Super Wizard', 'dragon': 'Super Dragon',
          'baby-dragon': 'InfernoDragon', 'miner': 'Super Miner', 'hog-rider': 'Super Hog Rider', 'valkyrie': 'EliteValkyrie',
          'witch': 'Head Witch', 'bowler': 'Super Bowler', 'minion': 'Super Minion', 'lava-hound': 'Ice Hound', 'yeti': None}
SIEGE = {'wall-wrecker': 'Siege Machine Ram', 'battle-blimp': 'Siege Machine Flyer', 'stone-slammer': 'Siege Bowler Balloon',
         'siege-barracks': 'Siege Machine Carrier', 'log-launcher': 'Siege Log Launcher', 'flame-flinger': 'Siege Catapult',
         'battle-drill': 'Battle Drill', 'troop-launcher': None, 'sky-wagon': None}
HEROES = {'barbarian-king': 'Barbarian King', 'archer-queen': 'Archer Queen', 'grand-warden': 'Grand Warden',
          'royal-champion': 'Warrior Princess', 'minion-prince': 'Minion Hero', 'dragon-duke': None}
PETS = {'lassi': 'Barky', 'electro-owl': 'Electrowl', 'mighty-yak': 'Bulldozer', 'unicorn': 'Unipony', 'frosty': 'Frosty',
        'diggy': 'Diggy', 'poison-lizard': 'Poison Lizard', 'phoenix': 'Phoenix', 'spirit-fox': 'Phase Fennec',
        'angry-jelly': 'Angry Jelly', 'sneezy': None, 'greedy-raven': None}
SUMMONS = ['Skeleton', 'Golem Secondary', 'AirDefenceSeekerFragment', 'Yetimite', 'Bat', 'Head Witch Skeleton',
           'Ice Hound Pup', 'Riderless Hog', 'Hogless Rider', 'Druid_Tank', 'Firemite', 'Lavaloon Pup',
           'GW equipment Lavaloon', 'GW equipment Lavaloon Pup', 'BarbKingEquipSnake', 'SpellBat', 'ShieldedSkeleton',
           'UnshieldedSkeleton', 'TrapSkeletonGround', 'TrapSkeletonAir', 'Icemite', 'AirSpawnerPetSpawn', 'PhoenixEgg',
           'Bat Enraged']
SPELL_GAME = {'lightning-spell': 'LighningStorm', 'healing-spell': 'HealingWave', 'rage-spell': None, 'haste-spell': 'Haste',
              'jump-spell': 'Jump', 'freeze-spell': 'Freeze', 'poison-spell': 'Poison', 'earthquake-spell': 'Earthquake',
              'clone-spell': 'Duplicate', 'invisibility-spell': 'Invisibility', 'overgrowth-spell': 'Overgrowth',
              'recall-spell': 'Recall', 'revive-spell': 'Revive', 'bat-spell': 'SpawnBats', 'skeleton-spell': 'SpawnSkele'}


def king_unit(section, name):
    return next((u for u in KING.get(section, []) if u.get('name') == name and u.get('village') in (None, 'home')), None)


def unit(slug, data, game, section, gate=None, kind='troop'):
    c = G['characters'].get(game or '') or (G['heroes'].get(game or '') if kind == 'hero' else None) \
        or (G['pets'].get(game or '') if kind == 'pet' else None)
    if game and not c:
        c = G['heroes'].get(game) or G['pets'].get(game)
    b = behaviour(c) if c else {}
    if not c:
        missing.append(f'{kind} {slug}: nessun parametro nei file di gioco')
    k = king_unit(section, data.get('name'))
    speed = data.get('movementSpeed', 0) / 8
    reach, every = data.get('range', .5), data.get('attackSpeed', 1)
    if k:
        precise = (k.get('movement_speed') or 0) / 100
        if precise and (not speed or abs(precise - speed) <= .2 * speed):
            speed = precise
        if k.get('attack_range') is not None and abs(k['attack_range'] / 100 - reach) <= .3:
            reach = k['attack_range'] / 100
        if k.get('attack_speed') and abs(k['attack_speed'] / 1000 - every) <= .15:
            every = k['attack_speed'] / 1000
    prefer = PREFER.get(str(data.get('preferredTarget', '')).lower(), b.get('prefer'))
    flying = b.get('flying') if c else bool(k and k.get('is_flying'))
    spec = {**b, 'id': slug, 'name': data.get('name', slug), 'kind': kind, 'housing': data.get('housingSpace', 0),
            'speed': speed, 'range': reach, 'every': every, 'targets': TARGETS.get(data.get('targetType'), None),
            'damageType': data.get('damageType'), 'flying': bool(flying), 'prefer': prefer, 'dataLevels': levels(data, gate)}
    if spec['targets'] is None:
        attack = str(data.get('attackType', ''))
        spec['targets'] = 'both' if 'Air' in attack and 'Ground Only' not in attack else 'ground'
        if c and kind in ('hero', 'pet'):
            spec['targets'] = 'both' if re.search(r'Air', attack) or kind == 'pet' and data.get('targetType') != 'ground' else 'ground'
    for key in ('numberOfTargets', 'summonCooldown', 'auraRange', 'searchRadius', 'freezeRadiusOnDefense',
                'freezeRadiusOnOffense', 'wallAttackSpeed', 'troopType', 'evolveTime',
                'lifetime'):
        if key in data:
            spec[key] = data[key]
    spec['source'] = ['pkg'] + (['game'] if c else []) + (['king'] if k else [])
    return spec


def build_units():
    troops = {}
    raw = pkg('troops')
    for slug, game in TROOPS.items():
        troops[slug] = unit(slug, raw[slug], game, 'troops')
        sup = raw[slug].get('superTroop')
        if sup:
            name = re.sub(r'[^a-z0-9]+', '-', sup['name'].lower()).strip('-')
            data = {**raw[slug], **sup}
            data.pop('superTroop', None)
            if 'targetType' not in sup:
                data['targetType'] = raw[slug].get('targetType')
            spec = unit(name, data, SUPERS.get(slug), 'troops')
            spec['base'] = slug
            troops[name] = spec
    ruin = raw['ruin-witch'].get('ruinKnight')
    knight = None
    if ruin:
        knight = unit('ruin-knight', ruin, None, 'troops')
        knight['wallMult'] = ruin.get('wallDamageMultiplier')
        knight['housing'] = 18          # note di bilanciamento dell'ottobre 2026
    siege = {s: unit(s, d, SIEGE.get(s), 'troops', kind='siege') for s, d in pkg('siege-machines').items()}
    heroes = {s: unit(s, d, HEROES.get(s), 'heroes', HALL_GATE, 'hero') for s, d in pkg('heroes').items()}
    for spec, (s, d) in zip(heroes.values(), pkg('heroes').items()):
        for row in spec['dataLevels']:
            row['dps'], row['damagePerShot'] = row.get('damagePerSecond'), row.get('damagePerHit')
    pets = {s: unit(s, d, PETS.get(s), 'pets', PET_GATE, 'pet') for s, d in pkg('pets').items()}
    for table in (pets, siege):
        for spec in table.values():
            for row in spec['dataLevels']:
                row.setdefault('dps', row.get('damagePerSecond', row.get('healingPerSecond')))
                row.setdefault('damagePerShot', row.get('damagePerHit'))
    for s, d in pkg('pets').items():
        for key in ('chainDamageDecay', 'maxBoogersSummoned', 'rageDamageIncreasePercent', 'rageDuration', 'rageSpeedIncrease'):
            if key in d:
                pets[s][key] = d[key]
    summons = {}
    for name in SUMMONS:
        c = G['characters'].get(name)
        if not c:
            missing.append(f'evocato {name}: assente nei file di gioco')
            continue
        hp, dps = c.get('Hitpoints') or [1], c.get('DPS') or c.get('Damage') or [0]
        spec = {**behaviour(c), 'id': name, 'name': name, 'kind': 'summon', 'housing': top(c.get('HousingSpace')) or 1,
                'source': ['game']}
        spec['targets'] = ('both' if top(c.get('AirTargets')) and top(c.get('GroundTargets'))
                           else 'air' if top(c.get('AirTargets')) else 'ground')
        every = spec.get('every', 1)
        spec['dataLevels'] = [clean({'level': i + 1, 'th': 1, 'hp': at(c, 'Hitpoints', i), 'dps': at(c, 'DPS', i) or 0,
                                     'damagePerShot': round((at(c, 'DPS', i) or 0) * every, 2),
                                     'deathDamage': at(c, 'DieDamage', i)}) for i in range(max(len(hp), len(dps)))]
        for row in spec['dataLevels']:
            row.setdefault('level', 1)
            row.setdefault('th', 1)
        summons[name] = spec
    if knight:
        summons['ruin-knight'] = knight
    guardians = {}
    for s, d in pkg('guardians').items():
        mode = d.get('mode') or {}
        spec = {'id': s, 'name': d['name'], 'kind': 'guardian', 'housing': 25, 'speed': mode.get('movementSpeed', 12) / 8,
                'range': mode.get('range', 1), 'every': mode.get('attackSpeed', 2), 'targets': 'both',
                'splash': mode.get('damageRadius'), 'dataLevels': levels(d), 'source': ['pkg']}
        for key in ('searchRadius', 'triggerRadius', 'patrolRadius', 'deathDamageRadius', 'pushbackRange'):
            if key in mode:
                spec[key] = mode[key]
        for key in ('rageDamageIncrease', 'rageSpeedIncrease'):
            if key in d:
                spec[key] = d[key]
        guardians[s] = spec
    return troops, siege, heroes, pets, summons, guardians


def build_spells():
    out = {}
    for slug, d in pkg('spells').items():
        spec = {'id': slug, 'name': d['name'], 'housing': d.get('housingSpace', 1), 'radius': d.get('radius'),
                'pulses': d.get('numberOfPulses'), 'between': d.get('timeBetweenPulses'), 'boost': d.get('boostTime'),
                'duration': d.get('spellDuration'), 'game': spell_params(SPELL_GAME.get(slug)),
                'dataLevels': [], 'source': ['pkg'] + (['game'] if SPELL_GAME.get(slug) else [])}
        for key in ('stunTime', 'clonedLifespan', 'hitpointDecayPerSecond', 'batStats', 'skeletonStats'):
            if key in d:
                spec[key] = d[key]
        for l in d['levels']:
            row = {k: v for k, v in l.items() if k not in ('images',) and 'Cost' not in k and 'Time' not in k
                   and 'Resource' not in k and not k.endswith('Required') and k != 'xpGained'}
            row['th'] = l.get('townHallRequired') or 1
            spec['dataLevels'].append(row)
        out[slug] = clean(spec)
    return out


def build_equipment():
    out = {}
    for slug, d in pkg('hero-equipment').items():
        rows = []
        for l in d['levels']:
            row = {'level': l['level'], 'th': SMITH_GATE[1].get(l.get('blacksmithLevelRequired'), 8),
                   'hp': l.get('hitpointIncrease', 0), 'recovery': l.get('hpRecoveryIncrease', 0)}
            row.update({k: (seconds(v) if isinstance(v, str) else v) for k, v in (l.get('stats') or {}).items()})
            rows.append(row)
        extra = {k: (seconds(v) if isinstance(v, str) else v) for k, v in (d.get('ability') or {}).items()}
        out[slug] = {'id': slug, 'name': d['name'], 'hero': d.get('hero'), 'rarity': d.get('rarity'),
                     'active': d.get('abilityType') == 'Active', 'ability': extra, 'dataLevels': rows, 'source': ['pkg']}
    return out


# codice della mappa -> (file, nome nei file di gioco)
BUILDINGS = {
    'TH': ('town-hall/town-hall', 'Town Hall'), 'CC': ('resource-buildings/clan-castle', None), 'W': ('walls/wall', None),
    'CN': ('defenses/cannon', 'Cannon'), 'AT': ('defenses/archer-tower', 'Archer Tower'), 'MO': ('defenses/mortar', 'Mortar'),
    'AD': ('defenses/air-defense', 'Air Defense'), 'WZ': ('defenses/wizard-tower', 'Wizard Tower'),
    'TE': ('defenses/hidden-tesla', 'Tesla Tower'), 'BT': ('defenses/bomb-tower', 'Bomb Tower'), 'XB': ('defenses/x-bow', 'Bow'),
    'IT': ('defenses/inferno-tower', 'Dark Tower'), 'AS': ('defenses/air-sweeper', 'Air Blaster'),
    'EA': ('defenses/eagle-artillery', 'Ancient Artillery'), 'SS': ('defenses/scattershot', 'Scattershot'),
    'ST': ('defenses/spell-tower', 'Spell Tower'), 'MN': ('defenses/monolith', 'Monolith'),
    'MA': ('defenses/multi-archer-tower', 'Merged Archer Tower'), 'RI': ('defenses/ricochet-cannon', None),
    'FS': ('defenses/firespitter', 'Firespitter'), 'MG': ('defenses/multi-gear-tower', None),
    'SW': ('defenses/super-wizard-tower', None), 'RT': ('defenses/revenge-tower', None),
    'CS': ('defenses/crafting-station', None), 'BH': ('defenses/builders-hut', 'Worker Building'),
    'GM': ('resource-buildings/gold-mine', None), 'GS': ('resource-buildings/gold-storage', None),
    'EC': ('resource-buildings/elixir-collector', None), 'ES': ('resource-buildings/elixir-storage', None),
    'DD': ('resource-buildings/dark-elixir-drill', None), 'DS': ('resource-buildings/dark-elixir-storage', None),
    'AC': ('army-buildings/army-camp', None), 'BK': ('army-buildings/barracks', None),
    'DB': ('army-buildings/dark-barracks', None), 'LB': ('army-buildings/laboratory', None),
    'SF': ('army-buildings/spell-factory', None), 'DF': ('army-buildings/dark-spell-factory', None),
    'WS': ('army-buildings/workshop', None), 'PH': ('army-buildings/pet-house', None), 'BS': ('army-buildings/blacksmith', None),
    'HH': ('army-buildings/hero-hall', None), 'HU': ('other/helper-hut', None), 'HB': (None, None), 'FC': (None, None),
    'PK': (None, None), 'GU': (None, None), 'SB': (None, None),
}
SIZES = {e['codice']: (e['lato'], e['nome']) for e in read(HERE.parent / 'ml' / 'catalogo.json')}
CATEGORY = {'TH': 'townhall', 'CC': 'castle', 'W': 'wall', 'GM': 'resource', 'GS': 'resource', 'EC': 'resource',
            'ES': 'resource', 'DD': 'resource', 'DS': 'resource'}
DEFENSES = {'CN', 'AT', 'MO', 'AD', 'WZ', 'TE', 'BT', 'XB', 'IT', 'AS', 'EA', 'SS', 'ST', 'MN', 'MA', 'RI', 'FS', 'MG',
            'SW', 'RT', 'CS', 'BH', 'FC', 'PK'}


def build_buildings():
    out = {}
    for code, (path, game) in BUILDINGS.items():
        size, name = SIZES[code]
        entry = {'code': code, 'name': name, 'size': size, 'category': CATEGORY.get(code, 'defense' if code in DEFENSES else 'army'),
                 'dataLevels': [], 'source': []}
        if path and (RAW / f'{path}.json').exists():
            d = read(RAW / f'{path}.json')
            entry['dataLevels'] = levels(d, skip_supercharge=True)
            if code == 'TH':
                for row, l in zip(entry['dataLevels'], d['levels']):
                    row['th'] = row['level']
                    weapon = l.get('weapon')
                    if weapon:
                        w = {k: v for k, v in weapon.items() if k != 'levels'}
                        w.update({k: v for k, v in weapon['levels'][-1].items() if k in ('dps', 'damagePerHit')})
                        row['weapon'] = w
            entry['modes'] = d.get('modes') or {}
            entry['targets'] = TARGETS.get(d.get('targetType'), 'both')
            entry['source'].append('pkg')
        b = G['buildings'].get(game or '')
        if b:
            get = lambda k: top(b.get(k))
            cell = lambda k: get(k) / 100 if get(k) else None
            sec = lambda k: get(k) / 1000 if get(k) else None
            entry['game'] = clean({
                'range': cell('AttackRange'), 'min': cell('MinAttackRange'), 'every': sec('AttackSpeed'),
                'splash': cell('DamageRadius'), 'push': (get('PushBack') or 0) / 100, 'projectile': projectile_speed(get('Projectile')),
                'burst': get('BurstCount'), 'burstDelay': sec('BurstDelay'), 'newTargetDelay': sec('NewTargetAttackDelay'),
                'trigger': cell('TriggerRadius'), 'ammo': get('AmmoCount'), 'altRange': cell('AltAttackRange'),
                'altTargets': get('AltNumMultiTargets'), 'dieDamage': get('DieDamage'), 'dieRadius': cell('DieDamageRadius'),
                'dieDelay': sec('DieDamageDelay'), 'wakeSpace': get('WakeUpSpace'), 'pushStrength': cell('ShockwavePushStrength'),
                'pierceRadius': cell('PenetratingRadius'), 'pierceExtra': cell('PenetratingExtraRange'),
                'groupRadius': cell('TargetGroupsRadius'),
            })
            entry['source'].append('game')
        out[code] = entry
    return out


def build_traps():
    codes = {'BM': ('bomb', 'Mine'), 'GB': ('giant-bomb', 'Superbomb'), 'AB': ('air-bomb', 'AirTrap'),
             'SM': ('seeking-air-mine', 'MegaAirTrap'), 'SP': ('spring-trap', 'Ejector'), 'SK': ('skeleton-trap', 'GhostTrap'),
             'TN': ('tornado-trap', 'TornadoTrap'), 'GG': ('giga-bomb', 'GigaBomb')}
    out = {}
    for code, (slug, game) in codes.items():
        d = read(RAW / 'traps' / f'{slug}.json')
        t = G['traps'].get(game, {})
        get = lambda k: top(t.get(k))
        size, name = SIZES[code]
        out[code] = clean({
            'code': code, 'name': name, 'size': size, 'targets': TARGETS.get(d.get('targetType'), 'both'),
            'trigger': d.get('triggerRadius') or (get('TriggerRadius') or 150) / 100,
            'radius': d.get('damageRadius') or (get('DamageRadius') or 0) / 100,
            'triggerSpace': d.get('triggerHousingSpace'), 'dataLevels': levels(d),
            'spawnDelay': (get('SpawnInitialDelayMs') or 0) / 1000, 'spawnEvery': (get('TimeBetweenSpawnsMs') or 0) / 1000,
            'throw': (get('ThrowDistance') or 0) / 100, 'source': ['pkg', 'game'],
        })
    return out


def build_crafted():
    out = {}
    for slug, d in pkg('crafted-defenses').items():
        modules = {}
        for m in d.get('modules') or []:
            modules[m['name']] = [u.get('stat') for u in m['upgrades']]
        out[slug] = {'id': slug, 'name': d['name'], 'stats': d.get('stats') or {}, 'modules': modules,
                     'targets': TARGETS.get(d.get('targetType'), 'both'), 'current': d.get('isCurrent', False), 'source': ['pkg']}
    return out


def apply_levels(target, changes, ramps):
    """Correzioni livello per livello: "patchLevels" modifica (o aggiunge) singoli livelli, "rampLevels" spalma
    un valore dal primo all'ultimo livello."""
    rows = target.setdefault('dataLevels', [])
    for level, fields in sorted(changes.items(), key=lambda kv: int(kv[0])):
        row = next((r for r in rows if r['level'] == int(level)), None)
        if row is None:
            row = {**(rows[-1] if rows else {}), 'level': int(level)}
            rows.append(row)
        row.update(fields)
    for field, (first, last) in ramps.items():
        top_level = max(r['level'] for r in rows)
        for row in rows:
            row[field] = round(first + (last - first) * (row['level'] - 1) / max(1, top_level - 1))


# ---------------------------------------------------------------- livelli e bilanciamenti del TH19

BUILDING_NAMES = {'TH': 'Town Hall', 'CC': 'Clan Castle', 'W': 'Wall', 'CN': 'Cannon', 'AT': 'Archer Tower', 'MO': 'Mortar',
                  'AD': 'Air Defense', 'WZ': 'Wizard Tower', 'TE': 'Hidden Tesla', 'BT': 'Bomb Tower', 'XB': 'X-Bow',
                  'IT': 'Inferno Tower', 'AS': 'Air Sweeper', 'EA': 'Eagle Artillery', 'SS': 'Scattershot', 'ST': 'Spell Tower',
                  'MN': 'Monolith', 'MA': 'Multi-Archer Tower', 'RI': 'Ricochet Cannon', 'FS': 'Firespitter', 'MG': 'Multi-Gear Tower',
                  'SW': 'Super Wizard Tower', 'RT': 'Revenge Tower', 'BH': "Builder's Hut", 'GM': 'Gold Mine', 'GS': 'Gold Storage',
                  'EC': 'Elixir Collector', 'ES': 'Elixir Storage', 'DD': 'Dark Elixir Drill', 'DS': 'Dark Elixir Storage',
                  'AC': 'Army Camp', 'BK': 'Barracks', 'DB': 'Dark Barracks', 'LB': 'Laboratory', 'SF': 'Spell Factory',
                  'DF': 'Dark Spell Factory', 'WS': 'Workshop', 'PH': 'Pet House', 'BS': 'Blacksmith', 'HH': 'Hero Hall',
                  'HU': 'Helper Hut', 'CS': 'Crafting Station', 'PK': 'Spiky Tower', 'FC': 'Firecracker Tower',
                  'GU': 'Guardian Shrine', 'SB': 'Squad Barracks'}
TRAP_NAMES = {'BM': 'Bomb', 'GB': 'Giant Bomb', 'AB': 'Air Bomb', 'SM': 'Seeking Air Mine', 'SP': 'Spring Trap',
              'SK': 'Skeleton Trap', 'TN': 'Tornado Trap', 'GG': 'Giga Bomb'}


def scaled(row, ratio):
    """Porta danni e cure di una riga (e delle sue parti: fasi, furia, aura) nella stessa proporzione."""
    out = {}
    for key, value in row.items():
        if isinstance(value, dict):
            out[key] = scaled(value, ratio)
        elif isinstance(value, (int, float)) and (key in ('dps', 'damagePerShot', 'damagePerHit', 'damagePerSecond')
                                                  or key.startswith('healingPer')):
            out[key] = round(value * ratio, 2)
        else:
            out[key] = value
    return out


def newer_levels(db):
    """Vita e danni dei dati più recenti; i campi che non contengono restano quelli del livello più vicino."""
    tables = {s: {x['name']: x for x in KING.get(s, []) if x.get('village') in (None, 'home')}
              for s in ('troops', 'heroes', 'pets', 'guardians', 'equipment', 'spells', 'buildings', 'traps')}
    updated = 0
    for section, table in (('troops', 'troops'), ('siege', 'troops'), ('heroes', 'heroes'), ('pets', 'pets'), ('guardians', 'guardians'),
                           ('buildings', 'buildings'), ('traps', 'traps'), ('equipment', 'equipment'), ('spells', 'spells')):
        for key, spec in db[section].items():
            name = BUILDING_NAMES.get(key) if section == 'buildings' else TRAP_NAMES.get(key) if section == 'traps' else spec.get('name')
            other = tables[table].get(name)
            rows = spec.get('dataLevels') or []
            if not other:
                continue
            old = {r['level']: r for r in rows}
            # le super truppe nelle altre fonti sono numerate col livello della truppa base: si sostituiscono tutte
            replace = section == 'troops' and bool(spec.get('base'))
            out = {} if replace else dict(old)
            for l in other['levels']:
                level, hp, dps = l['level'], l.get('hitpoints'), abs(l.get('dps') or 0)
                if replace and rows:
                    base = min(rows, key=lambda r: abs((r.get('hp') or 0) - (hp or 0)))
                elif level in old:
                    base = old[level]
                else:
                    below = [r for r in rows if r['level'] < level]
                    base = below[-1] if below else (rows[0] if rows else {})
                row = dict(base)
                if section == 'equipment':
                    if hp is not None:
                        row['hp'] = hp
                    if dps:
                        row['dpsIncrease'] = dps
                    if l.get('heal_on_activation'):
                        row['recovery'] = l['heal_on_activation']
                elif section == 'traps':
                    if l.get('damage'):
                        row['damage'] = l['damage']
                elif section == 'spells':
                    if level in old:
                        continue
                    damage = abs(l.get('damage') or 0)
                    if damage:
                        for field in ('maxDamagePerSecond', 'damage', 'healingPerPulse'):
                            if field in row:
                                row[field] = damage
                                break
                    if l.get('duration') and 'spellDuration' in row:
                        row['spellDuration'] = l['duration']
                else:
                    # chi cura ha nei dati un danno negativo: la proporzione si applica alle cure
                    heals = (l.get('dps') or 0) < 0
                    mine = base.get('healingPerSecond') if heals else base.get('dps') or base.get('damagePerSecond')
                    # la torre infernale indica nei dati il danno della prima fase: non si confronta
                    if dps and mine and key != 'IT' and abs(dps - mine) > 0.6:
                        row = scaled(row, dps / mine)
                        if heals:
                            row['healingPerSecond'] = dps
                        else:
                            row['dps'] = dps
                    if hp:
                        row['hp'] = hp
                    if l.get('death_damage') and 'deathDamage' in row and level not in old:
                        row['deathDamage'] = l['death_damage']
                row['level'] = level
                if section == 'buildings' and key == 'TH':
                    row['th'] = level
                elif l.get('required_townhall'):
                    row['th'] = l['required_townhall']
                if row != old.get(level):
                    updated += 1
                    if level not in old and key not in ('TH',):
                        row['derived'] = True      # danni secondari presi in proporzione dal livello precedente
                out[level] = row
            spec['dataLevels'] = [out[k] for k in sorted(out)]
            spec['source'] = sorted(set(spec.get('source', [])) | {'king'})
    return updated


def main():
    troops, siege, heroes, pets, summons, guardians = build_units()
    db = {'troops': troops, 'siege': siege, 'heroes': heroes, 'pets': pets, 'summons': summons, 'guardians': guardians,
          'spells': build_spells(), 'equipment': build_equipment(), 'buildings': build_buildings(), 'traps': build_traps(),
          'crafted': build_crafted()}
    print('righe di livello aggiornate o aggiunte dai dati recenti:', newer_levels(db))
    # correzioni e novità ufficiali: si sovrappongono alle fonti, voce per voce
    for origin, fixes in (('wiki', WIKI), ('official', OFFICIAL)):     # le note ufficiali hanno l'ultima parola
        for section, entries in fixes.items():
            if section.startswith('_'):
                continue
            for key, patch in entries.items():
                target = db[section].setdefault(key, {'id': key, 'source': []})
                patch = dict(patch)
                changes, ramps = patch.pop('patchLevels', {}), patch.pop('rampLevels', {})
                target.update(patch)
                apply_levels(target, changes, ramps)
                target['source'] = sorted(set(target.get('source', [])) | {origin})
    text = json.dumps(db, ensure_ascii=False, separators=(',', ':'))
    (HERE / 'db.js').write_text('// generato da sim/build_db.py\nconst SIM_DB = ' + text +
                                ";\nif (typeof module !== 'undefined') module.exports = SIM_DB;\n", encoding='utf-8', newline='\n')
    (HERE / 'mancanti.txt').write_text('\n'.join(missing) + '\n', encoding='utf-8')
    print({k: len(v) for k, v in db.items()}, f'| {len(text) / 1024:.0f} KB | senza parametri di gioco: {len(missing)}')
    for m in missing:
        print('  ', m)


if __name__ == '__main__':
    main()
