#!/usr/bin/env python3
"""Scan combat logs for SPELL_CAST_SUCCESS: spellId -> name, count, specs seen.
Usage: python3 -I scan-casts.py out.json log1.txt[.gz] log2 ...  (read-only on logs)"""
import sys, gzip, json, re, collections
out, files = sys.argv[1], sys.argv[2:]
spec_of = {}
res = collections.defaultdict(lambda: {'name': '', 'count': 0, 'specs': collections.Counter(), 'logs': set()})
for f in files:
    op = gzip.open if f.endswith('.gz') else open
    with op(f, 'rt', errors='replace') as fh:
        for line in fh:
            if 'COMBATANT_INFO' in line:
                head = line.split('[', 1)[0].split(',')
                try: spec_of[head[1]] = int(head[-2] if head[-1] == '' else head[-1])
                except Exception: pass
                continue
            if 'SPELL_CAST_SUCCESS' not in line: continue
            p = line.split('  ', 1)[1].split(',') if '  ' in line else None
            if not p or len(p) < 11 or not p[1].startswith('Player-'): continue
            try: sid = int(p[9])
            except ValueError: continue
            r = res[sid]; r['name'] = p[10].strip('"'); r['count'] += 1
            r['specs'][spec_of.get(p[1], 0)] += 1; r['logs'].add(f.split('/')[-1])
json.dump({str(k): {'name': v['name'], 'count': v['count'], 'specs': dict(v['specs']), 'logs': sorted(v['logs'])} for k, v in res.items()}, open(out, 'w'))
print(len(res), 'spells')
