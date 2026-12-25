import json,os
from mut import *
o=[]
for f in sorted(os.listdir(B+'dump')):
    if not f.startswith(('p','h')): continue
    try: log=open(B+'log/'+f[:-4]+'.log',errors='replace').read()
    except OSError: continue
    if 'output-stencils' not in log and not log.rstrip().endswith('Preprocessing graphical objects...'): continue
    sc,st=parse(B+'dump/'+f)
    for i,x in enumerate(sc):
        s,w=convert(x,st)
        if s: s['id']=f[:-4]+(f'-{i}' if i else '');o.append(s)
json.dump(o,open('mut.json','w'));print(len(o))
