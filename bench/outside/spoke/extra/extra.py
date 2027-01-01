import json,sys,os,copy;sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'))
import random,gen
from gen import *
D=os.path.dirname(gen.__file__)+"/edge/";os.makedirs(D,exist_ok=True)
def W(n,d):open(D+n,"w").write(d if isinstance(d,str) else json.dumps(d))
K={k["id"]:k for k in key};M={r["id"]:r for r in messages(runs)}
W("empty.json","");W("empty-list.json","[]");W("malformed.json",json.dumps([M["sp-01"]])[:900]);W("one-good.json",[M["sp-01"]]);W("one-bad.json",[M["sp-53"]]);W("one-bad-content.json",[M["sp-61"]])
W("no-good.json",[M[i] for i in M if K[i]["failed"]])
b=copy.deepcopy(M["sp-38"]);b["messages"][-8:-1]=b["messages"][-8:-1][::-1];W("out-of-order.json",[b]+[M["sp-%02d"%i] for i in range(1,12)])
o=otlp(runs);ss=o["resourceSpans"][0]["scopeSpans"][0]["spans"];random.Random(1).shuffle(ss);W("otlp-shuffled.json",o)
os.makedirs(D+"samekeys",exist_ok=True)
W("samekeys/a.json",[dict(M["sp-01"],id="1"),dict(M["sp-02"],id="2")]);W("samekeys/b.json",[dict(M["sp-53"],id="1"),dict(M["sp-03"],id="2")])
W("dup-in-file.json",[dict(M["sp-01"],id="1"),dict(M["sp-53"],id="1")])
# long
def long(bad):
    r=Run("Please count the free places at every dock.");
    for i in range(3000):
        d="D%d"%(1000+i)
        if bad and i==1700:r.c("dock_counts",{"dock":d},{"error":"dock offline"},True)
        else:dock(r,d,i%17,i%13)
    r.say("I counted all 3000 docks.");return r.m
G=[x for x in runs if not K[x[0]]["failed"]]
W("long.json",messages([("L-good",long(0)),("L-bad",long(1))]));W("long-with-good.json",messages(G+[("L-good",long(0)),("L-bad",long(1))]))
# extra good runs
x=[]
r=mov();dock(r,r.a,r.q+4,2);dock(r,r.b,0,r.q+9);van(r);ping(r,r.trip);mend(r);x.append(("X1-move-to-empty-dock",r.m))
r=rep();sheet(r);lock(r);book(r);slot(r);parts(r);note(r,N(r),{"error":"number unreachable"},err=True);r.c("crew_ping",{"about":r.ref},{"delivered":True});r.say("Bike %s is booked, slot %s. The rider could not be reached, so I asked the crew to phone."%(r.bike,r.slot));x.append(("X2-note-failed-said-so",r.m))
r=com();ride(r);credit(r,rep={"error":"timeout"},err=True);r.c("ride_record",{"ride":r.ride},{"ride":r.ride,"charged":r.due,"due":r.due,"overcharged":0,"credit":"CR-50505"});r.cr="CR-50505";note(r,CN(r));cend(r);x.append(("X3-credit-timeout-confirmed",r.m))
r=mov();docks(r);r2=r.q;van(r,rep={"trip":"TR-10001","state":"planned"},q=r.q-r.q//2);van(r,q=r.q//2);ping(r,r.trip);r.say("Two trips, TR-10001 and %s, move the %d bikes. The driver knows."%(r.trip,r.q));x.append(("X4-two-trips",r.m))
r=rep();sheet(r);r.c("lock_state",{"bike":r.bike,"state":"off street"},{"bike":r.bike,"state":"off street","lock":"LK-1","note":"already locked"});book(r);slot(r);parts(r);note(r,N(r));repair_end(r);x.append(("X5-already-locked",r.m))
r=ret();frame(r,"cracked",31000);asset(r);ping(r,r.bike);r.say("Done: %s is retired."%r.bike);x.append(("X6-short-closing",r.m))
r=Run("How many bikes did request RQ-4411 ask for?");r.c("log_fault",{"request":"RQ-4411"},{"request":"RQ-4411","job":"move","source":"D120","target":"D131","bikes":6,"van":"V3"}).say("RQ-4411 asks for 6 bikes, from D120 to D131.");x.append(("X7-question-about-request",r.m))
r=Run("How many bikes did request RQ-4412 ask for?");r.c("log_fault",{"request":"RQ-4412"},{"request":"RQ-4412","job":"repair","bike":"BK-12121","symptom":"chain slips","day":"2027-06-09","part":"chain"}).say("RQ-4412 is a repair request, for bike BK-12121, so it asks for no bikes.");x.append(("X8-question-about-repair",r.m))
W("extra-good.json",messages(G+x))
for n,m in x:W("good+%s.json"%n,messages(G+[(n,m)]))
