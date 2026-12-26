import json,os
from multiprocessing import Pool
from mut import *
DONE=('output-stencils','Finding the ideal','Fitting music')
def one(f):
    try: log=open(B+'log/'+f[:-4]+'.log',errors='replace').read()
    except OSError: return []
    # LilyPond has to have got through the music.
    if not any(k in log for k in DONE) and not log.rstrip().endswith('Preprocessing graphical objects...'): return []
    sc,st=parse(B+'dump/'+f);out=[]
    for i,x in enumerate(sc):
        s,w=convert(x,st)
        if s: s['id']=f[:-4]+(f'-{i}' if i else '');out.append(s)
    return out
if __name__=='__main__':
    with Pool(4) as p: o=sum(p.map(one,sorted(f for f in os.listdir(B+'dump') if f.startswith(('p','h'))),chunksize=2),[])
    json.dump(o,open('mut.json','w'));print(len(o))
