#!/usr/bin/env bash
# Lists untested lines and branches, worst files first. Raw material for refilling BACKLOG.md.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
export CI=1
out="$LOG/coverage"
vitest() { (cd "$1" && npx vitest run --coverage --coverage.provider=v8 '--coverage.include=src/**/*.ts' --coverage.reporter=lcovonly "--coverage.reportsDirectory=$out/$2"); }
jest() { (cd apps/mobile && npx jest --coverage '--collectCoverageFrom=src/**/*.{ts,tsx}' '--collectCoverageFrom=app/**/*.tsx' --coverageReporters=lcovonly "--coverageDirectory=$out/mobile"); }
vitest packages/db db >"$LOG/gaps-db.log" 2>&1 &
vitest apps/api api >"$LOG/gaps-api.log" 2>&1 &
jest >"$LOG/gaps-mobile.log" 2>&1 &
wait
python3 - "$out/db/lcov.info=packages/db" "$out/api/lcov.info=apps/api" "$out/mobile/lcov.info=apps/mobile" <<'PY'
import os, sys
rows = []
for spec in sys.argv[1:]:
    path, base = spec.split('=')
    if not os.path.exists(path):
        print('no coverage for', base); continue
    name, lines, branches = '', set(), set()
    for raw in open(path):
        key, _, value = raw.strip().partition(':')
        if key == 'SF': name, lines, branches = value, set(), set()
        elif key == 'DA' and value.split(',')[1] == '0': lines.add(int(value.split(',')[0]))
        elif key == 'BRDA' and value.split(',')[3] in ('0', '-'): branches.add(int(value.split(',')[0]))
        elif raw.startswith('end_of_record') and (lines or branches):
            rows.append((len(lines) + len(branches - lines), base + '/' + name.split(base + '/')[-1], lines, branches - lines))
def ranges(numbers):
    parts = []
    for n in sorted(numbers):
        if parts and n == parts[-1][1] + 1: parts[-1][1] = n
        else: parts.append([n, n])
    return ','.join(str(a) if a == b else f'{a}-{b}' for a, b in parts[:8])
for _, name, lines, branches in sorted(rows, key=lambda r: -r[0])[:25]:
    print(name, *(['lines ' + ranges(lines)] if lines else []), *(['branches ' + ranges(branches)] if branches else []))
PY
