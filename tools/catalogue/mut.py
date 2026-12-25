import json,collections,re,os,statistics
from fractions import Fraction as F
B='/home/user/mutopia/'
ALT={F(0):'',F(1,2):'#',F(-1,2):'b',F(1):'##',F(-1):'bb'}
def parse(path):
    scores=[];staves={};cur=None
    for l in open(path):
        w=l.split()
        if not w: continue
        if w[0]=='SCORE': cur={'N':[],'B':[],'T':[]};scores.append(cur)
        elif w[0]=='S': staves[w[1]]=(w[2] if len(w)>4 else '',w[-2])
        elif cur is None: continue
        elif w[0]=='N' and len(w)>=11:
            cur['N'].append(dict(st=w[1],p=int(F(w[2]))+60,w='CDEFGAB'[int(w[3])%7]+ALT.get(F(w[4]),''),s=F(w[5])*4,g=F(w[6]),d=F(w[7])*4,gd=F(w[8]),tie=w[9]=='T',f=w[10]))
        elif w[0]=='B': cur['B'].append((int(w[1]),F(w[2])*4,F(w[3])*4,F(w[4])*4,F(w[5])*4,w[6]=='R'))
        elif w[0]=='T': cur['T'].append((w[1],F(w[3])*4))
    return scores,staves
def convert(sc,staves):
    if not sc['N'] or not sc['B']: return None,'empty'
    by=collections.defaultdict(list)
    for n in sc['N']:
        if staves.get(n['st'],('',))[0].lower()!='null': by[n['st']].append(n) # "null" only carries lyrics
    if not by: return None,'empty'
    if len(by)>2: return None,'staves %d'%len(by)
    av={k:statistics.mean(n['p'] for n in v) for k,v in by.items()}
    ks=sorted(by,key=lambda k:-av[k]);hand={k:'RL'[i] for i,k in enumerate(ks)}
    if len(ks)==2:
        nm=[staves.get(k,('',''))[0].lower() for k in ks]
        if re.match(r'(down|low|lh|left|bass|two|dn)',nm[0]) and re.match(r'(up|rh|right|treb|one)',nm[1]): hand={ks[0]:'L',ks[1]:'R'}
    ties=collections.Counter(sc['T']);out=[]
    for k,v in by.items():
        v.sort(key=lambda n:(n['s'],n['g'],n['p']));open_={}
        # candidates for ties: same key ends exactly where the next one starts
        starts=collections.defaultdict(list)
        real=[n for n in v if n['g']==0 and n['d']>0]
        for n in real: starts[n['s']].append(n)
        ends=collections.defaultdict(list)
        gone=set()
        for s in sorted(starts):
            need=ties.get((k,s),0)
            here=starts[s]
            pairs=[(a,b) for b in here for a in ends.get(s,[]) if a['p']==b['p'] and id(a) not in gone or (a['p']==b['p'] and a.get('head'))]
            pairs.sort(key=lambda ab:not ab[0]['tie']);used=set()
            for a,b in pairs:
                if need<=0 or id(b) in used: break
                h=a.get('head',a);h['d']+=b['d'];b['head']=h;b['gone']=True;used.add(id(b));need-=1
            for n in here: ends[s+(n['d'] if not n.get('gone') else n['d'])].append(n)
        for n in v:
            if n.get('gone'):continue
            gr=n['g']!=0
            if not gr and n['d']<=0: continue
            out.append([n['p'],float(n['s']+(n['g']*4*F(1,2) if gr else 0)),float(n['d']) if not gr else .12,hand[k],n['w'],int(n['f']) if n['f'].isdigit() and 1<=int(n['f'])<=5 else 0,1 if gr else 0])
    bars=[];last=None
    for b,m,mp,ts,tp,r in sc['B']:
        key=('up',) if mp<0 else (b,)
        if key!=last: bars.append((m-mp if mp>0 and bars and m-mp>bars[-1][0] else m,ts));last=key
    end=max(max(n[1]+n[2] for n in out),float(sc['B'][-1][1]))
    while len(bars)>1 and float(bars[-1][0])>=end-.01: bars.pop()
    bs=[float(x[0]) for x in bars]+[end]
    ts=collections.Counter(float(x[1]) for x in bars).most_common(1)[0][0]
    tp=next((float(t[4]) for t in sc['B'] if t[4]>0),0)
    lo=min(0,min(n[1] for n in out))
    out=[[n[0],round(max(0,n[1]),3),round(n[2],3)]+n[3:] for n in out];out.sort(key=lambda n:(n[1],n[0]))
    return dict(beats=ts,bpm=round(tp),starts=[round(x,3) for x in bs],notes=out,rep=any(t[5] for t in sc['B'][1:-1])),''
if __name__=='__main__':
    n=collections.Counter()
    for f in sorted(os.listdir(B+'dump')):
        for sc in (r:=parse(B+'dump/'+f))[0]:
            s,why=convert(sc,r[1]);n[why or 'ok']+=1
    print(n)
    r=parse(B+'dump/test.txt');s,_=convert(r[0][0],r[1]);print(s['beats'],s['bpm'],s['starts'][:8],len(s['starts']),len(s['notes']),s['notes'][:10],[n for n in s['notes'] if n[2]>1.5][:5])
