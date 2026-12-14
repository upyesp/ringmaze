#!/usr/bin/env python3
"""Regenerate CURATED_PARS and CURATED_ROUTES in src/content/played-set.ts
from `pnpm mazes:transcribe --json` output (the JSON block in a log file)."""
import json
import re
import sys

log_path, played_set_path = sys.argv[1], sys.argv[2]
log = open(log_path).read()
start = log.index('{\n  "contentVersion"')
depth = 0
end = start
for i, ch in enumerate(log[start:], start):
    if ch == '{':
        depth += 1
    elif ch == '}':
        depth -= 1
        if depth == 0:
            end = i + 1
            break
data = json.loads(log[start:end])

pars_lines = []
for c in data['curated']:
    key = f"{c['tier']}:{c['number']}"
    pars = c['pars']
    pars_lines.append(
        f'  ["{key}", {{ rotationPar: {pars["rotationPar"]!r}, solveTimeParMs: {pars["solveTimeParMs"]!r} }}],'
    )

def num(x: float) -> str:
    return repr(x)

route_lines = []
for key in [f"{c['tier']}:{c['number']}" for c in data['curated']]:
    route = data['routes'][key]
    route_lines.append(f'  ["{key}", {{')
    route_lines.append('    steps: [')
    for s in route['steps']:
        route_lines.append(
            f"        {{ ring: '{s['ring']}', wall: '{s['wall']}', gateIndex: {s['gateIndex']}, rotation: {num(s['rotation'])}, role: '{s['role']}' }},"
        )
    route_lines.append('    ],')
    route_lines.append(f'    rotation: {num(route["rotation"])},')
    route_lines.append('  }],')

new_pars = 'const CURATED_PARS: ReadonlyMap<string, { rotationPar: number; solveTimeParMs: number }> = new Map([\n' + '\n'.join(pars_lines) + '\n])'
new_routes = 'const CURATED_ROUTES: ReadonlyMap<string, Route> = new Map([\n' + '\n'.join(route_lines) + '\n])'

src = open(played_set_path).read()
src = re.sub(
    r'const CURATED_PARS: ReadonlyMap<string, \{ rotationPar: number; solveTimeParMs: number \}> = new Map\(\[.*?\n\]\)',
    new_pars.replace('\\', '\\\\'),
    src, count=1, flags=re.S)
src = re.sub(
    r'const CURATED_ROUTES: ReadonlyMap<string, Route> = new Map\(\[.*?\n\]\)',
    new_routes.replace('\\', '\\\\'),
    src, count=1, flags=re.S)
open(played_set_path, 'w').write(src)
print(f'wrote {len(pars_lines)} pars and {len(route_lines)} routes')
