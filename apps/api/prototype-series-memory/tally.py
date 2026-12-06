import json,re,sys,itertools
d=json.load(open(sys.argv[1]))
m=lambda x:sum(x)/len(x) if x else 0
def grams(t,n=4):
    w=re.findall(r"[a-z0-9']+",t.lower()); return {tuple(w[i:i+n]) for i in range(len(w)-n+1)}
print(len(d['series']),'series',len(d['labels']),'labels',len(d['rankings']),'rankings')
print('kind cond | distinct open/shape/end | callbacks/post wk2-6, posts with, max, unwelcome | unsupported/post | list% | words | endsQ% | 4gram overlap w/ prior | prompt tok wk6 | rank connected, follow (1 best), follow firsts')
for k in('list','open'):
  for c in('none','said','said+told','full'):
    L=[l for l in d['labels'] if l['kind']==k and l['condition']==c]
    R=[s for s in d['series'] if s['kind']==k and s['condition']==c]
    P=[p for s in R for p in s['posts']]
    cb=[p for l in L for p in l['posts'][1:]]
    ov=[]
    for s in R:
      for i in range(1,len(s['posts'])):
        g=grams(s['posts'][i]['text']); pr=set().union(*[grams(q['text']) for q in s['posts'][:i]]); ov.append(len(g&pr)/len(g))
    rk=[r for r in d['rankings'] if r['kind']==k]
    pos=lambda f:m([r[f].index(c)+1 for r in rk if c in r[f]])
    print(k,c,'| %.1f %.1f %.1f'%tuple(m([l[f] for l in L]) for f in('distinctOpenings','distinctShapes','distinctEndings')),
     '| %.2f %d/%d max%d unw%d'%(m([p['callbacks'] for p in cb]),sum(p['callbacks']>0 for p in cb),len(cb),max(p['callbacks'] for p in cb),sum(p['callbackWelcome'] is False for p in cb)),
     '| %.1f'%m([len(p['wrong']) for l in L for p in l['posts']]),
     '| %d'%(100*m([bool(re.search(r'(?m)^\s*(-|\d+\.|•)\s',p['text'])) for p in P])),
     '| %d'%m([len(p['text'].split()) for p in P]),
     '| %d'%(100*m([p['text'].rstrip().endswith('?') for p in P])),
     '| %.3f'%m(ov),'| %d'%m([s['posts'][-1]['promptTokens'] for s in R]),
     '| %.2f %.2f %d/%d'%(pos('connected'),pos('follow'),sum(r['follow'][0]==c for r in rk),len(rk)))
