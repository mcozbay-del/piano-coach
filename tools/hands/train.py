import numpy as np,json,time,sys
X=np.fromfile('X.f32','<f4').reshape(-1,26);Y=np.fromfile('Y.u8','u1').astype('f4');G=np.fromfile('G.i32','<i4')
X=np.clip(X,-4,4);tr=G%2==0;cnt=np.bincount(G);pw=1/np.sqrt(cnt[G]);pw/=pw[tr].mean()
r=np.random.default_rng(int(sys.argv[2]) if len(sys.argv)>2 else 0);H=[26,40,20,1];W=[r.normal(size=(a,b)).astype('f4')*np.sqrt(2/a) for a,b in zip(H,H[1:])];B=[np.zeros(b,'f4') for b in H[1:]]
P=W+B;M=[np.zeros_like(p) for p in P];V=[np.zeros_like(p) for p in P]
def fw(x):
    a=[x]
    for i in range(3):
        x=x@W[i]+B[i]
        if i<2:x=np.maximum(x,0)
        a.append(x)
    return a
I=np.flatnonzero(tr);T0=time.time();S=float(sys.argv[1]);t=0
while time.time()-T0<S:
    lr=2e-3*(1-(time.time()-T0)/S)+2e-5;b=r.choice(I,1024);x=X[b]+r.normal(size=(1024,26)).astype('f4')*.02;a=fw(x);p=1/(1+np.exp(-a[3][:,0]));d=((p-Y[b])*pw[b]/1024)[:,None].astype('f4');gW=[0]*3;gB=[0]*3
    for i in(2,1,0):
        gW[i]=a[i].T@d+1e-4*W[i];gB[i]=d.sum(0);d=d@W[i].T
        if i:d*=a[i]>0
    t+=1
    for k,(q,g) in enumerate(zip(P,gW+gB)):
        M[k]=.9*M[k]+.1*g;V[k]=.999*V[k]+.001*g*g;q-=lr*(M[k]/(1-.9**t)/(np.sqrt(V[k]/(1-.999**t))+1e-8)).astype('f4')
z=fw(X)[3][:,0];ok=(z>0)==(Y>0)
for n,m in(('train',tr),('held out',~tr)):print(n,np.mean([ok[(G==g)&m].mean() for g in np.unique(G[m])]).round(4))
print(t);json.dump({'W':[[[round(float(v),3) for v in row] for row in w] for w in W],'B':[[round(float(v),3) for v in b] for b in B]},open('net.json','w'))
