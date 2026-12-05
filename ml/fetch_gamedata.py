"""Scarica lati e quantità per Municipio degli edifici e li riassume in ml/gamedata.json."""
import json
import urllib.request
from pathlib import Path

RAW = 'https://raw.githubusercontent.com/chiefpansancolt/clash-of-clans-data/main/'
API = 'https://api.github.com/repos/chiefpansancolt/clash-of-clans-data/git/trees/main?recursive=1'
KINDS = ('army-buildings', 'defenses', 'resource-buildings', 'traps', 'walls', 'town-hall', 'other')


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'generic-client'}), timeout=60) as r:
        return json.loads(r.read())


out = {}
for entry in get(API)['tree']:
    parts = entry['path'].split('/')
    if len(parts) < 4 or parts[:2] != ['data', 'home'] or parts[2] not in KINDS or not entry['path'].endswith('.json'):
        continue
    data = get(RAW + entry['path'])
    if not isinstance(data, dict) or 'name' not in data:
        continue
    counts = {c['townHallLevel']: c['count'] for c in data.get('availablePerTownHall') or [] if 'count' in c}
    out[data.get('id') or Path(entry['path']).stem] = {'size': data.get('size'), 'counts': counts, 'kind': parts[2]}
    print(parts[2], data.get('id'), data.get('size'), counts.get(18))
Path(__file__).with_name('gamedata.json').write_text(json.dumps(out, indent=1))
print(len(out))
