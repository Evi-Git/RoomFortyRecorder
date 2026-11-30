import os
import json, re, glob, datetime
specs=json.load(open(os.environ.get('OUT','specs.json')))
S=open(os.environ.get('WA_DIR','../WoWAnalyzer')+'/src/game/SPECS.ts').read()
specid=dict((k,int(v)) for k,v in re.findall(r"\n  ([A-Z_]+): \{\s*id: (\d+)",S))
talent_entries={}; by_id={}; by_name={}
for f in glob.glob(os.environ.get('WA_DIR','../WoWAnalyzer')+'/src/common/TALENTS/*.ts'):
    cls=f.split('/')[-1][:-3]
    t=open(f).read()
    for m in re.finditer(r"\n  ([A-Z0-9_]+): \{(.*?)\n  \},", t, re.S):
        body=m.group(2)
        im=re.search(r"\bid: (\d+)", body); nm=re.search(r"\bname: (['\"])((?:\\.|(?!\1).)*)\1", body)
        em=re.search(r"entryIds: \[([\d, ]*)\]", body)
        if not (im and em): continue
        ents=[int(e) for e in em.group(1).split(',') if e.strip()]
        talent_entries.setdefault(m.group(1),ents)
        by_id.setdefault(int(im.group(1)),ents)
        if nm: by_name.setdefault((cls,nm.group(2).replace("\\'","'")),ents)
HEALERS={65,105,256,257,264,270,1468}
# The header carries the WoWAnalyzer commit's date, so regenerating from the
# same clone gives the same file on any day.
import subprocess
WA_DATE=subprocess.run(['git','-C',os.environ.get('WA_DIR','.'),'log','-1','--format=%cs'],capture_output=True,text=True).stdout.strip() or datetime.date.today().isoformat()

# Hand-picked layer (1.9.177): tools/analyze-presets/curated/<specId>.json
# replaces a spec's generated list. {"ref": "<generated id>", ...overrides}
# keeps a generated widget (its cooldown and talent IDs follow WoWAnalyzer on
# the next regeneration); "talentFrom": <spell ID or WoWAnalyzer TALENTS key>
# looks the talent entry IDs up like the generated ones. "source" and "note"
# are for people and are left out of specPresets.ts.
CURATED=os.path.join(os.path.dirname(os.path.abspath(__file__)),'curated')
KINDS={'castEfficiency','cooldownWindow','procConsumption','buffUptime','resourceWaste','count','breakdown','activeTime'}
NEEDS_SPELL={'castEfficiency','cooldownWindow','procConsumption','buffUptime'}
ALLOWED={'id','kind','title','section','spell','cooldown','charges','ends','spells','min','goodSpells','what','power','metric','show','talent','target','optional','on','measure','talentCooldowns','forms','exact'}
errors=[]
def talent_for(cls, key):
    if isinstance(key,int): return by_id.get(key)
    return talent_entries.get(key) or by_name.get((cls,key))
def curated(sid, cls, generated):
    f=os.path.join(CURATED,'%d.json'%sid)
    if not os.path.exists(f): return None
    data=json.load(open(f))
    gen={w['id']:w for w in generated}
    out=[]; ids=set()
    for e in data['widgets']:
        e=dict(e)
        if 'ref' in e:
            ref=e.pop('ref')
            base=gen.get(ref)
            if not base: errors.append('%d: ref %r not in the generated list'%(sid,ref)); continue
            e={**base,**e}
        tf=e.pop('talentFrom',None)
        if tf is not None:
            ents=talent_for(cls,tf)
            if not ents: errors.append('%d: talentFrom %r not found'%(sid,tf))
            else: e['talent']=ents
        for tc in e.get('talentCooldowns') or []:
            tf2=tc.pop('talentFrom',None)
            if tf2 is not None:
                ents=talent_for(cls,tf2)
                if not ents: errors.append('%d: %s talentCooldowns talentFrom %r not found'%(sid,e.get('id'),tf2))
                else: tc['talent']=ents
            if not tc.get('talent') or not tc.get('cooldown'): errors.append('%d: %s talentCooldowns entry needs talent and cooldown'%(sid,e.get('id')))
        e.pop('source',None); e.pop('note',None)
        bad=set(e)-ALLOWED
        if bad: errors.append('%d: %s has unknown keys %s'%(sid,e.get('id'),sorted(bad)))
        if e.get('kind') not in KINDS: errors.append('%d: %s has unknown kind %r'%(sid,e.get('id'),e.get('kind')))
        if e.get('kind') in NEEDS_SPELL and not (e.get('spell') or {}).get('name'): errors.append('%d: %s needs spell.name'%(sid,e.get('id')))
        if e.get('on') not in (None,'self','enemies','allies'): errors.append('%d: %s on=%r'%(sid,e.get('id'),e.get('on')))
        t=e.get('target')
        if e.get('measure') not in (None,'average'): errors.append('%d: %s measure=%r'%(sid,e.get('id'),e.get('measure')))
        if t is not None and e.get('measure')!='average' and not (0<t<=1): errors.append('%d: %s target %r not in (0,1]'%(sid,e.get('id'),t))
        if e.get('id') in ids: errors.append('%d: duplicate id %s'%(sid,e.get('id')))
        ids.add(e.get('id'))
        out.append(e)
    # One heading per section: a section's widgets sit together.
    seen=[]
    for w in out:
        sec=w.get('section')
        if seen and seen[-1]==sec: continue
        if sec in seen: errors.append('%d: section %r is split (move its widgets together)'%(sid,sec))
        seen.append(sec)
    return out
KEEP={'ROTATIONAL','ROTATIONAL_AOE','COOLDOWNS','SEMI_DEFENSIVE','HEALER_DAMAGING_SPELL'}
out={}; notes={}
for path,v in specs.items():
    sid=specid.get(v['spec'] or '')
    if not sid: continue
    healer=sid in HEALERS
    ws=[{'id':'active','kind':'activeTime'},{'id':'breakdown','kind':'breakdown','metric':'healing' if healer else 'damage'}]
    if not healer: ws.append({'id':'waste','kind':'resourceWaste'})
    abil=[a for a in v['abilities'] if a['castEfficiency'] and a['category'] in KEEP]
    src='castEfficiency'
    if not abil:
        abil=[a for a in v['abilities'] if a['category']=='COOLDOWNS' and a['cooldown'] and a['cooldown'].get('s',0)>=30]
        src='cooldowns'
    seen=set()
    # cooldowns first, then rotational
    abil.sort(key=lambda a:(0 if a['category']=='COOLDOWNS' else 1))
    for a in abil:
        sp=a['spells'][0]
        if sp['name'] in seen: continue
        seen.add(sp['name'])
        w={'id':'ce-%d'%sp['id'],'kind':'castEfficiency','spell':{'name':sp['name'],'id':sp['id']}}
        cd=a['cooldown'] or {}
        if 's' in cd and re.fullmatch(r"\d+(\.\d+)?",cd['raw']): w['cooldown']=cd['s']
        if a['charges'] and a['charges']>1: w['charges']=a['charges']
        if a.get('recommended'): w['target']=a['recommended']
        cls=path.split('/')[0]
        ents=talent_entries.get(sp['key']) or by_id.get(sp['id']) or by_name.get((cls,sp['name']))
        if ents: w['talent']=ents
        elif a.get('talentGated') or sp['key'].endswith('_TALENT'): w['optional']=True
        ws.append(w)
    cur=curated(sid, path.split('/')[0], ws)
    if cur is not None:
        ws=cur; src='curated'
    out[sid]=ws
    notes[sid]={'path':path,'patch':v['patch'],'sections':v['sections'],'source':src}
lines=['/**',
 ' * [RoomFortyRecorder] Logs → Analyze: starting widgets per spec (1.9.111).',
 ' *',
 ' * GENERATED from WoWAnalyzer (github.com/WoWAnalyzer/WoWAnalyzer, '+WA_DATE+'):',
 ' * each spec\'s graded abilities (its Abilities module: cast efficiency',
 ' * suggestions, cooldowns, charges and recommended efficiency) and the',
 ' * talent entry IDs from its talent tables, plus the hand-picked layer in',
 ' * tools/analyze-presets/curated/ (buff and DoT uptimes, procs, cooldown',
 ' * windows, sections). Only facts (spell IDs, names, cooldowns) are taken.',
 ' * Regenerate rather than hand-edit; the guild',
 ' * preset (shared on the server) overrides these.',
 ' */',
 "import type { WidgetSpec } from './analyze';",'',
 '/** spec ID -> widgets. */',
 'export const SPEC_PRESETS: Record<number, WidgetSpec[]> = '+json.dumps(out,indent=2)+';','',
 "/** spec ID -> WoWAnalyzer's guide sections (shown as a hint), and patch. */",
 'export const SPEC_GUIDE: Record<number, { sections: string[]; patch: string | null }> = '+json.dumps({k:{'sections':n['sections'],'patch':n['patch']} for k,n in notes.items()},indent=2)+';','']
if errors:
    print('\n'.join('ERROR '+e for e in errors)); raise SystemExit(1)
open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../src/renderer/logs/specPresets.ts'),'w').write('\n'.join(lines))
for k,n in sorted(notes.items(), key=lambda x:x[1]['path']):
    ce=[w for w in out[k] if w['kind']=='castEfficiency']
    print(f"{n['path']:26} {k:5} {n['source']:14} {len(ce):2} CE: "+', '.join(w['spell']['name']+('' if 'talent' in w else '*') for w in ce)[:150])
