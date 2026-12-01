#!/usr/bin/env python3
"""Cross-check catalog.tsv: WoWAnalyzer name for each id, and casts in logs.
Usage: python3 -I check.py WoWAnalyzer/src midnight-casts.json older-casts.json > check-table.md
(casts JSON from scan-casts.py; 'midnight' = logs from the Midnight client)"""
import re, glob, json, sys
src, midf, oldf = sys.argv[1:4]
names = {}
for f in glob.glob(src + '/common/TALENTS/*.ts') + glob.glob(src + '/common/SPELLS/*.ts') + glob.glob(src + '/common/SPELLS/midnight/*.ts'):
    for m in re.finditer(r"id:\s*(\d+),\s*name:\s*(?:'((?:[^'\\]|\\.)*)'|\"([^\"]*)\")", open(f).read()):
        names.setdefault(int(m.group(1)), set()).add((m.group(2) or m.group(3)).replace("\\'", "'"))
mid, old = json.load(open(midf)), json.load(open(oldf))
print('| Class | Id | Name | WoWAnalyzer | Cast in Midnight logs (spec: n) | Older logs |')
print('|---|---|---|---|---|---|')
for l in open('tools/plan-spells/catalog.tsv'):
    if l.startswith('#'): continue
    c, i, n = l.split('\t')[:3]
    wa = names.get(int(i))
    m, o = mid.get(i), old.get(i)
    print('| %s | %s | %s | %s | %s | %s |' % (
        c.title(), i, n, ', '.join(sorted(wa)) if wa else 'not found by id',
        ', '.join('%s: %s' % kv for kv in sorted(m['specs'].items(), key=lambda kv: -kv[1])) if m else '-',
        o['count'] if o else '-'))
