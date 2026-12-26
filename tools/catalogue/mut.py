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
        elif w[0]=='N' and len(w)>=13:
            cur['N'].append(dict(st=w[1],p=int(F(w[2]))+60,w='CDEFGAB'[int(w[3])%7]+ALT.get(F(w[4]),''),s=F(w[5])*4,g=F(w[6]),d=F(w[7])*4,gd=F(w[8]),tie=w[9]=='T',f=w[10],id=w[11],v=w[12]))
        elif w[0]=='B': cur['B'].append((int(w[1]),F(w[2])*4,F(w[3])*4,F(w[4])*4,F(w[5])*4,w[6]=='R'))
        elif w[0]=='T': cur['T'].append((w[2],w[3]))
    return scores,staves
def join_ties(notes,ties):
    # Every tie names the two notes it joins.
    by={n['id']:n for n in notes};after={a:b for a,b in ties if a in by and b in by and a!=b};joined=set(after.values())
    # A tie without its notes: the source still marks where it starts.
    starts=collections.defaultdict(list)
    for n in notes: starts[(n['st'],n['p'],n['s'])].append(n)
    for n in notes:
        if n['tie'] and n['id'] not in after and n['g']==0:
            m=next((m for m in starts[(n['st'],n['p'],n['s']+n['d'])] if m['id'] not in joined and m['g']==0),None)
            if m: after[n['id']]=m['id'];joined.add(m['id'])
    # Marked as tied in the source, but the note it should lead to was never found.
    lost=sum(1 for n in notes if n['tie'] and n['id'] not in after and n['g']==0)
    for n in sorted(notes,key=lambda n:(n['s'],n['g'])):
        if n['id'] in joined: continue
        k=n
        while k['id'] in after:
            k=by[after[k['id']]];k['gone']=True
            if n['g']==0: n['d']=max(n['d'],k['s']+k['d']-n['s'])
        # A small note tied into a real one is that note, struck a little early.
        if n['g']!=0 and k is not n and k['d']>0: k.pop('gone',None);n['gone']=True
    return lost
def one_press(notes,again):
    # Two voices can share a key; a player presses it once.
    out=[];last={}
    for n in sorted(notes,key=lambda n:(n['s'],n['g'],n['p'],-n['d'])):
        if n['g']==0:
            b=last.get(n['p'])
            if b and b['s']==n['s']:
                b['d']=max(b['d'],n['d'])
                if n['f'].isdigit() and not b['f'].isdigit(): b['f']=n['f']
                continue
            if b and b['s']+b['d']>n['s']: b['d']=n['s']-b['s'];again.append(n)
            last[n['p']]=n
        out.append(n)
    return [n for n in out if n['g']!=0 or n['d']>0]
def cost(notes,hands,sounding):
    # How awkward one bar is when each voice is played by the given hand.
    c=0
    at=collections.defaultdict(lambda:{'R':[],'L':[]})
    for n in notes: at[n['s']][hands[n['v']]].append(n)
    for s,m in at.items():
        for h in 'RL':
            p=[n['p'] for n in m[h]]
            if not p: continue
            if max(p)-min(p)>16: c+=3
            held=[n['p'] for n in sounding if n['s']<s<n['s']+n['d']-F(1,8) and hands.get(n['v'],n['side'])==h]
            both=p+held
            if held and max(p)-min(p)<=16 and max(both)-min(both)>16: c+=2 if h=='R' else .5 # the pedal can hold a bass note
        if m['R'] and m['L'] and min(n['p'] for n in m['R'])<max(n['p'] for n in m['L']): c+=1
    return c
def share(notes,hand,bs):
    # The staff usually says which hand plays. Now and then it cannot be: a whole voice then goes to the other hand.
    import bisect,itertools
    for n in notes: n['side']=n['h']=hand[n['st']]
    bars=collections.defaultdict(list)
    for n in notes:
        if n['g']==0: bars[bisect.bisect_right(bs,float(n['s'])+1e-6)-1].append(n)
    moved=collections.Counter();better={};total=collections.Counter()
    for b,l in bars.items():
        voices=sorted({n['v'] for n in l})
        home={v:collections.Counter(n['side'] for n in l if n['v']==v).most_common(1)[0][0] for v in voices}
        split={v for v in voices if len({n['side'] for n in l if n['v']==v})>1}
        sounding=l+[n for n in bars.get(b-1,[]) if n['s']+n['d']>min(m['s'] for m in l)]
        for v in voices: total[v]+=1
        if split or len(voices)>6: continue
        base=cost(l,home,sounding);best=(base,home)
        for k in range(1,2**len(voices)):
            h={v:('RL'[home[v]=='R'] if k>>i&1 else home[v]) for i,v in enumerate(voices)}
            c=cost(l,h,sounding)+.7*bin(k).count('1')
            if c<best[0]-.01: best=(c,h)
        better[b]=(best[1],home,l,sounding,base)
        for v in voices:
            if best[1][v]!=home[v]: moved[v]+=1
    often={v for v in moved if moved[v]>=max(3,.25*total[v])}
    for b,(h,home,l,sounding,base) in better.items():
        for v in often:
            if v in h and h[v]==home[v]:
                t=dict(h);t[v]='RL'[home[v]=='R']
                if cost(l,t,sounding)<=cost(l,h,sounding)+1.6: h=t
        for n in l: n['h']=h[n['v']]
        for n in notes:
            if n['g']!=0 and n['v'] in h and l[0]['s']-4<n['s']<=l[-1]['s'] and bisect.bisect_right(bs,float(n['s'])+1e-6)-1==b: n['h']=h[n['v']]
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
    notes=[n for v in by.values() for n in v if n['g']!=0 or n['d']>0]
    lost=join_ties(notes,sc['T'])
    notes=[n for n in notes if not n.get('gone')]
    bars=[];last=None
    for b,m,mp,ts,tp,r in sc['B']:
        key=('up',) if mp<0 else (b,)
        if key!=last: bars.append((m-mp if mp>0 and bars and m-mp>bars[-1][0] else m,ts));last=key
    end=max(max(float(n['s']+n['d']) for n in notes),float(sc['B'][-1][1]))
    while len(bars)>1 and float(bars[-1][0])>=end-.01: bars.pop()
    bs=[float(x[0]) for x in bars]+[end]
    if len(by)==2: share(notes,hand,bs)
    else:
        for n in notes: n['h']='R'
    out=[]
    again=[]
    for n in one_press(notes,again):
        gr=n['g']!=0
        out.append([n['p'],float(n['s']+(n['g']*2 if gr else 0)),.12 if gr else float(n['d']),n['h'],n['w'],int(n['f']) if n['f'].isdigit() and 1<=int(n['f'])<=5 else 0,1 if gr else 0])
    ts=collections.Counter(float(x[1]) for x in bars).most_common(1)[0][0]
    tp=next((float(t[4]) for t in sc['B'] if t[4]>0),0)
    speeds=[]
    for t in sc['B']:
        v=round(float(t[4]))
        if v>0 and (not speeds or speeds[-1][1]!=v):
            if speeds and speeds[-1][0]==float(t[1]): speeds.pop()
            speeds.append([round(float(t[1]),3),v])
    lo=min(0,min(n[1] for n in out))
    out=[[n[0],round(max(0,n[1]),3),round(n[2],3)]+n[3:] for n in out];out.sort(key=lambda n:(n[1],n[0]))
    return dict(lost=lost,again=len(again),speeds=speeds,beats=ts,bpm=round(tp),starts=[round(x,3) for x in bs],notes=out,rep=any(t[5] for t in sc['B'][1:-1])),''
if __name__=='__main__':
    n=collections.Counter()
    for f in sorted(os.listdir(B+'dump')):
        for sc in (r:=parse(B+'dump/'+f))[0]:
            s,why=convert(sc,r[1]);n[why or 'ok']+=1
    print(n)
    r=parse(B+'dump/test.txt');s,_=convert(r[0][0],r[1]);print(s['beats'],s['bpm'],s['starts'][:8],len(s['starts']),len(s['notes']),s['notes'][:10],[n for n in s['notes'] if n[2]>1.5][:5])
