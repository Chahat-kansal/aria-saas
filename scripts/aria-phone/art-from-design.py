import cv2,numpy as np
A=cv2.imread('/mnt/user-data/uploads/55eebe7a-image.png');B=cv2.imread('/mnt/user-data/uploads/28546184-image.png')
# 1 the flower: the lock screen, without what is written on it
x0,y0,x1,y1=359,44,746,890
im=A[y0:y1,x0:x1].copy();h,w=im.shape[:2];m=np.zeros((h,w),np.uint8)
R=lambda a,b,c,d:cv2.rectangle(m,(a-x0,b-y0),(c-x0,d-y0),255,-1);C=lambda a,b,r:cv2.circle(m,(a-x0,b-y0),r,255,-1)
R(384,58,444,82);R(615,58,732,82);C(553,62,15);R(536,106,570,146);R(498,160,606,190);R(425,192,680,294);C(416,797,31);C(692,797,31);R(482,822,624,846);R(500,860,606,878)
sm=cv2.inpaint(im,m,9,cv2.INPAINT_TELEA)
# the sky is a soft gradient: fill it by solving from the edges, so nothing streaks
def soft(img,mask,it=3000):
    small=cv2.resize(img,None,fx=.25,fy=.25,interpolation=cv2.INTER_AREA).astype(np.float32);k=cv2.resize(mask,(small.shape[1],small.shape[0]))>0
    for _ in range(it): b=cv2.blur(small,(3,3));small[k]=b[k]
    up=cv2.resize(small,(img.shape[1],img.shape[0]),interpolation=cv2.INTER_CUBIC);a=cv2.GaussianBlur(mask,(0,0),2)[...,None]/255.
    return np.clip(img*(1-a)+up*a,0,255).astype(np.uint8)
sm=soft(sm,cv2.dilate(m,np.ones((5,5))))
# rounded screen corners
c=np.zeros((h,w),np.uint8);r=42;cv2.rectangle(c,(r,3),(w-r,h-3),255,-1);cv2.rectangle(c,(3,r),(w-3,h-r),255,-1);[cv2.circle(c,p,r-3,255,-1) for p in((r,r),(w-r,r),(r,h-r),(w-r,h-r))]
sm=soft(sm,cv2.dilate(255-c,np.ones((5,5))),1500)
def big(i,W):
    while i.shape[1]<W: i=cv2.resize(i,None,fx=min(2,W/i.shape[1]),fy=min(2,W/i.shape[1]),interpolation=cv2.INTER_LANCZOS4);i=cv2.bilateralFilter(i,7,14,5);g=cv2.GaussianBlur(i,(0,0),1.6);i=cv2.addWeighted(i,1.45,g,-.45,0)
    return i
f=big(sm,1080);cv2.imwrite('/tmp/flower.png',f);print(f.shape)
# 2 the ribbon on the green phone
im=B[40:880,86:506].copy();cv2.imwrite('/tmp/rib.png',big(B[84:282,316:506],760))
# the stem under the phone button, drawn back in
S=np.array([[250,2040],[205,2095],[140,2150],[88,2178]],float)
t=np.linspace(0,1,80)[:,None];P=((1-t)**3*S[0]+3*(1-t)**2*t*S[1]+3*(1-t)*t*t*S[2]+t**3*S[3]).astype(int)
def line(w,col,blur):
    L=np.zeros(f.shape[:2],np.uint8);[cv2.line(L,tuple(map(int,P[i])),tuple(map(int,P[i+1])),255,max(2,int(w*(1-.55*i/80)))) for i in range(79)]
    a=cv2.GaussianBlur(L,(0,0),blur)[...,None]/255.;return a*np.array(col,float),a
g=f.astype(float)
for w,c,bl,o in ((40,(190,225,255),16,.55),(17,(120,180,232),2.2,.9),(6,(215,240,255),1.5,.9)):
    _,a=line(w,c,bl);g=g*(1-a*o)+np.array(c,float)*a*o
# a speck by the battery
mm=np.zeros(f.shape[:2],np.uint8);cv2.rectangle(mm,(980,0),(1080,110),255,-1);g=soft(g.astype(np.uint8),mm,1500)
W,H=1080,2361
def save(n,i,q=82,w=None):
    i=np.clip(i,0,255).astype(np.uint8)
    if w:i=cv2.resize(i,(w,int(i.shape[0]*w/i.shape[1])),interpolation=cv2.INTER_AREA)
    i=i.astype(float)+np.random.default_rng(1).normal(0,.8,i.shape);cv2.imwrite('/home/claude/aria-saas/public/aria-phone/%s.webp'%n,np.clip(i,0,255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,q])
def night(i,lo,hi,k=2.6):
    L=cv2.cvtColor(np.clip(i,0,255).astype(np.uint8),cv2.COLOR_BGR2GRAY)[...,None]/255.;L=np.clip((L-.45)/.55,0,1)**k
    sat=(i-i.mean(axis=2,keepdims=True))
    return np.array(lo,float)*(1-L)+np.array(hi,float)*L+sat*.9*L**.5
g=g.astype(float);save('pearl-light',g);nf=night(g,(46,22,20),(250,205,190));save('pearl-dark',nf)
b1=cv2.GaussianBlur(cv2.resize(g.astype(np.uint8),(540,1180)),(0,0),52).astype(float)*.82+np.array((250,238,244))*.18
save('pearl-soft-light',b1,96);save('pearl-soft-dark',cv2.GaussianBlur(cv2.resize(np.clip(nf,0,255).astype(np.uint8),(540,1180)),(0,0),52).astype(float)*.62+np.array((40,20,20))*.38,96)
# 2 green: his ribbon on his pale blue
rb=big(B[84:276,324:508],690).astype(float);rh,rw=rb.shape[:2]
yy,xx=np.mgrid[0:H,0:W].astype(float);yy/=H;xx/=W
base=np.array((253,243,240),float)*np.ones((H,W,1));mixin=lambda c,cx,cy,s,o:(np.exp(-(((xx-cx)/s)**2+((yy-cy)/(s*.62))**2))*o)[...,None]
for c,cx,cy,s,o in (((246,216,190),1.,.16,.6,.85),((250,226,205),.9,.5,.55,.6),((252,232,236),.05,.35,.5,.7),((248,222,200),.1,.95,.6,.7),((252,240,222),.9,.9,.4,.6)): a=mixin(c,cx,cy,s,o);base=base*(1-a)+np.array(c,float)*a
def ribbon(bg,W2,oy,night_):
    r=cv2.resize(rb.astype(np.uint8),(W2,int(rh*W2/rw)),interpolation=cv2.INTER_AREA if W2<rw else cv2.INTER_CUBIC).astype(float);h2=r.shape[0];ox=W-W2
    ry,rx=np.mgrid[0:h2,0:W2].astype(float);ry/=h2;rx/=W2
    a=np.clip(rx/.3,0,1)**1.3*np.clip(ry/.16,0,1)*np.clip((1-ry)/.2,0,1)**1.2
    a=a*(np.clip((r.max(axis=2)-r.min(axis=2)-95)/80.,0,1) if night_ else np.clip(.25+np.abs(r-np.array((246,214,188),float)).max(axis=2)/90.,0,1))
    a=cv2.GaussianBlur(a,(0,0),4 if night_ else 3)[...,None];o=bg.copy();o[oy:oy+h2,ox:]=o[oy:oy+h2,ox:]*(1-a)+r*(.85 if night_ else 1)*a;return o
d=np.array((34,24,10),float)*np.ones((H,W,1))
for c,cx,cy,s_,o in (((74,58,16),1.,.14,.7,.8),((60,40,14),.1,.6,.6,.6),((66,56,10),.9,.95,.5,.6)): q=mixin(c,cx,cy,s_,o);d=d*(1-q)+np.array(c,float)*q
save('aqua-light',ribbon(base,520,30,False),84);save('aqua-lock-light',ribbon(base,1080,760,False),84);save('aqua-dark',ribbon(d,520,30,True),84);save('aqua-lock-dark',ribbon(d,1080,760,True),84)
