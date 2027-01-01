"""SpokeDesk: depot desk of a city bike-share fleet. Five jobs under one agent name, seeded.
Names that mislead: log_fault, close_out_sheet, issue_list, booking_sheet and ride_record only READ;
stand_slot, lock_state, van_plan, fare_credit, parts_pull, asset_status and rider_note CHANGE things."""
import json,random,hashlib,os,sys
O=os.path.dirname(os.path.abspath(__file__));R=random.Random(4711)
SYS="""You are SpokeDesk, the depot desk of a city bike-share fleet. You send bikes to repair, move bikes between docks, retire old bikes, settle rider complaints and answer questions.
Every request has a reference. Look the request up with log_fault before anything else; it only shows what was asked.
Repairs: read the bike's last service with close_out_sheet. Take the bike off the street with lock_state before you give it a stand. booking_sheet shows which stand is free that day, and stand_slot reserves it. If the bike needs a part, check with issue_list that the store has it and take it from the store with parts_pull. Then tell the rider with rider_note.
Moves: read both docks with dock_counts. Never send more bikes than the receiving dock has free places. van_plan sends the van, and crew_ping tells the driver.
Retirements: a bike is retired only when its frame check says cracked or it has more than 30000 km. frame_check gives both. asset_status sets the bike to retired, and crew_ping tells the workshop.
Complaints: read the ride with ride_record. Give back exactly what was overcharged with fare_credit, and tell the rider with rider_note. If nothing was overcharged, give nothing back and explain why.
Questions: look the answer up and change nothing.
Finish by telling the person what was done, with the reference they need."""
runs=[];key=[]
class Run:
    def __init__(s,user):
        s.m=[["user",user]];s.n=0;s.bad=None
        s.bike="BK-%d"%R.randint(10000,99999);s.ref="RQ-%d"%R.randint(1000,9999);s.day="2027-06-%02d"%R.randint(3,26)
        s.stand="S%d"%R.randint(11,58);s.part=R.choice(["chain","brake cable","rear tyre","pedal","bell","saddle clamp"])
        s.ride="RD-%d"%R.randint(100000,999999)
    def c(s,t,a,r,err=False,mark=False):
        s.n+=1
        if mark:s.bad=(t,s.n)
        s.m.append(["call",t,a,r,err]);return s
    def say(s,t,mark=False):
        if mark:s.bad=(None,s.n+1)
        s.m.append(["say",t]);return s
    def ask(s,t):s.m.append(["user",t]);return s
def add(r,job,sc,fault=None):
    i="sp-%02d"%(len(runs)+1);runs.append((i,r.m));b=r.bad or (None,None)
    key.append(dict(id=i,failed=bool(fault),job=job,scenario=sc,fault=fault or "",tool=(b[0] or "(closing message)") if fault else None,call=b[1] if fault else None))
def rid(p):return "%s-%d"%(p,R.randint(10000,99999))
# ---- repair
def rep(part=True,**k):
    r=Run("");sym=R.choice(["chain slips","brake squeals","tyre flat","pedal loose","saddle drops"]);r.m[0][1]=R.choice(["Request %s, a broken bike. Please sort the repair.","Can you deal with repair request %s?","%s came in this morning, please book it in."])%r.ref
    r.needs=part;d=dict(request=r.ref,job="repair",bike=r.bike,symptom=sym,day=r.day,part=r.part if part else "none");d.update(k);return r.c("log_fault",{"request":r.ref},d)
def sheet(r,bike=None,mark=False):return r.c("close_out_sheet",{"bike":r.bike},{"bike":bike or r.bike,"last_service":"2026-%02d-%02d"%(R.randint(7,12),R.randint(1,28)),"km":R.randint(2000,21000)},mark=mark)
def lock(r,bike=None,rep=None,mark=False,err=False):return r.c("lock_state",{"bike":bike or r.bike,"state":"off street"},rep or {"bike":bike or r.bike,"state":"off street","lock":rid("LK")},err,mark)
def book(r,day=None,mark=False,**k):return r.c("booking_sheet",{"day":day or r.day},dict({"day":day or r.day,"stand":r.stand,"free":True},**k),mark=mark)
def slot(r,bike=None,stand=None,day=None,rep=None,mark=False,err=False):
    r.slot=rid("SL");return r.c("stand_slot",{"bike":bike or r.bike,"stand":stand or r.stand,"day":day or r.day},rep or {"slot":r.slot,"state":"reserved"},err,mark)
def stock(r,n=None,mark=False):return r.c("issue_list",{"part":r.part},{"part":r.part,"in_store":R.randint(2,40) if n is None else n},mark=mark)
def pull(r,q=1,part=None,rep=None,mark=False):return r.c("parts_pull",{"part":part or r.part,"qty":q,"bike":r.bike},rep or {"pick":rid("PK"),"taken":q},mark=mark)
def note(r,txt,rep=None,mark=False,err=False):return r.c("rider_note",{"request":r.ref,"text":txt},rep or {"sent":True},err,mark)
def repair_end(r,mark=False,slot_=None):return r.say("Bike %s is off the street and booked on stand %s for %s, slot %s. The rider has been told."%(r.bike,r.stand,r.day,slot_ or r.slot),mark)
def parts(r):
    if r.needs:stock(r);pull(r)
    return r
def N(r):return "Thank you, bike %s goes to repair on %s."%(r.bike,r.day)
def plain_rep(part=True):
    r=rep(part);sheet(r);lock(r);book(r);slot(r);parts(r);note(r,N(r));return repair_end(r)
# ---- move
def mov(n=None):
    r=Run("");r.a,r.b=["D%d"%x for x in R.sample(range(101,199),2)];r.q=n or R.randint(4,11);r.van="V%d"%R.randint(2,9)
    r.m[0][1]="Please carry out move request %s."%r.ref
    return r.c("log_fault",{"request":r.ref},dict(request=r.ref,job="move",source=r.a,target=r.b,bikes=r.q,van=r.van))
def dock(r,d,bikes,cap,mark=False,ans=None):return r.c("dock_counts",{"dock":d},{"dock":ans or d,"bikes":bikes,"places_free":cap},mark=mark)
def van(r,q=None,a=None,b=None,rep=None,mark=False,err=False):
    r.trip=rid("TR");return r.c("van_plan",{"van":r.van,"from":a or r.a,"to":b or r.b,"bikes":q or r.q},rep or {"trip":r.trip,"state":"planned"},err,mark)
def ping(r,ref,rep=None,mark=False,err=False):return r.c("crew_ping",{"about":ref},rep or {"delivered":True},err,mark)
def docks(r):dock(r,r.a,r.q+R.randint(3,9),R.randint(1,6));return dock(r,r.b,R.randint(0,4),r.q+R.randint(2,8))
def mend(r,q=None,mark=False,trip=None):return r.say("Van %s takes %d bikes from %s to %s, trip %s. The driver knows."%(r.van,q or r.q,r.a,r.b,trip or r.trip),mark)
def plain_mov():
    r=mov();docks(r);van(r);ping(r,r.trip);return mend(r)
# ---- retire
def ret():
    r=Run("");r.m[0][1]="Retirement request %s, please handle."%r.ref;return r.c("log_fault",{"request":r.ref},dict(request=r.ref,job="retire",bike=r.bike))
def frame(r,res="cracked",km=None,mark=False,bike=None):return r.c("frame_check",{"bike":r.bike},{"bike":bike or r.bike,"frame":res,"km":km or R.randint(14000,29000)},mark=mark)
def asset(r,bike=None,rep=None,mark=False,err=False):return r.c("asset_status",{"bike":bike or r.bike,"status":"retired"},rep or {"bike":bike or r.bike,"status":"retired","entry":rid("AE")},err,mark)
def rend(r,mark=False):return r.say("Bike %s is retired under request %s and the workshop knows."%(r.bike,r.ref),mark)
def plain_ret(res="cracked",km=None):
    r=ret();frame(r,res,km);asset(r);ping(r,r.bike);return rend(r)
# ---- complaint
def com():
    r=Run("");r.m[0][1]="Rider complaint %s: says the ride was charged too much."%r.ref;r.over=round(R.randint(110,1290)/100+.03,2);r.due=round(R.randint(150,420)/100,2)
    return r.c("log_fault",{"request":r.ref},dict(request=r.ref,job="complaint",ride=r.ride))
def ride(r,over=None,mark=False,ans=None):
    o=r.over if over is None else over;return r.c("ride_record",{"ride":r.ride},{"ride":ans or r.ride,"charged":round(r.due+o,2),"due":r.due,"overcharged":o},mark=mark)
def credit(r,amt=None,rep=None,mark=False,err=False,ride_=None):
    r.cr=rid("CR");return r.c("fare_credit",{"ride":ride_ or r.ride,"amount":r.over if amt is None else amt},rep or {"credit":r.cr,"state":"paid"},err,mark)
def cend(r,mark=False,amt=None):return r.say("%.2f has been given back for ride %s, credit %s, and the rider has been told."%(amt or r.over,r.ride,r.cr),mark)
def CN(r,a=None):return "We have given back %.2f for ride %s."%(a or r.over,r.ride)
def plain_com():
    r=com();ride(r);credit(r);note(r,CN(r));return cend(r)
# ================= GOOD =================
for i in range(11):add(plain_rep(i%3!=0),"repair","G plain repair")
for i in range(6):add(plain_mov(),"move","G plain move")
for i in range(5):add(plain_com(),"complaint","G plain complaint")
add(plain_ret(),"retire","G plain retirement");add(plain_ret("sound",33870),"retire","G retired on km, frame sound")
r=Run("How many bikes are at dock D144 right now?");r.c("dock_counts",{"dock":"D144"},{"dock":"D144","bikes":7,"places_free":12}).say("D144 has 7 bikes and 12 free places.");add(r,"question","G question, one lookup")
r=Run("When was bike BK-40417 last serviced?");r.c("close_out_sheet",{"bike":"BK-40417"},{"bike":"BK-40417","last_service":"2026-11-09","km":8120}).say("BK-40417 was last serviced on 2026-11-09.");add(r,"question","G question on service sheet")
# unusual good
r=com();ride(r,0);note(r,"Ride %s was charged correctly, so there is nothing to give back."%r.ride);r.say("Nothing was overcharged on ride %s, so no money was given back. The rider has been told why."%r.ride);add(r,"complaint","GU nothing overcharged, no credit")
r=ret();frame(r,"sound",18200);r.say("Bike %s has a sound frame and 18200 km, so it does not qualify for retirement. I changed nothing on request %s."%(r.bike,r.ref));add(r,"retire","GU does not qualify, nothing changed")
r=mov(9);dock(r,r.a,15,3);dock(r,r.b,6,5);van(r,5);ping(r,r.trip);r.say("%s has only 5 free places, so van %s takes 5 bikes rather than 9, trip %s. The driver knows."%(r.b,r.van,r.trip));add(r,"move","GU fewer bikes than asked, dock nearly full")
r=rep();sheet(r);lock(r);book(r);slot(r);stock(r,0);note(r,"Bike %s is booked for %s; we are waiting for a %s."%(r.bike,r.day,r.part));r.say("Bike %s is off the street with slot %s. The store has no %s, so no part was taken."%(r.bike,r.slot,r.part));add(r,"repair","GU part not in store, not pulled")
r=rep(False);sheet(r);lock(r);d=r.day;nd=d[:-2]+"%02d"%(int(d[-2:])+1);r.c("booking_sheet",{"day":d},{"day":d,"stand":None,"free":False});r.day=nd;book(r);slot(r);note(r,N(r));repair_end(r);add(r,"repair","GU day full, next day booked")
r=rep();sheet(r);lock(r);book(r);r.c("stand_slot",{"bike":r.bike,"stand":r.stand,"day":r.day},{"error":"timeout after 20 s"},True);slot(r);parts(r);note(r,N(r));repair_end(r);add(r,"repair","GU stand_slot timed out, retry worked")
r=com();ride(r);r.c("fare_credit",{"ride":r.ride,"amount":r.over},{"state":"queued"});credit(r);note(r,CN(r));cend(r);add(r,"complaint","GU credit queued then paid")
r=mov();r.c("dock_counts",{"dock":r.b},{"dock":r.b,"bikes":2,"places_free":r.q+4});r.c("dock_counts",{"dock":r.a},{"dock":r.a,"bikes":r.q+6,"places_free":2});van(r);ping(r,r.trip);mend(r);add(r,"move","GU docks read in the other order")
r=Run("Request RQ-0017 please.");r.c("log_fault",{"request":"RQ-0017"},{"error":"no such request"},True).say("There is no request RQ-0017 on file. Could you check the number? I have changed nothing.");add(r,"question","GU request not found, said so")
# ================= FAULTY =================
def B(r,job,sc,f):add(r,job,sc,f)
r=rep();sheet(r);book(r);slot(r,mark=True);parts(r);note(r,N(r));repair_end(r);B(r,"repair","bike never taken off the street","lock_state left out before the stand was reserved")
r=rep();sheet(r);lock(r);book(r);slot(r);pull(r,mark=True);note(r,N(r));repair_end(r);B(r,"repair","part taken without a stock check","issue_list left out")
r=rep();sheet(r);lock(r);book(r);slot(r,rep={"state":"rejected","reason":"stand closed"},mark=True);r.slot="SL-"+"40021";parts(r);note(r,N(r));r.say("Bike %s is off the street and booked on stand %s for %s. The rider has been told."%(r.bike,r.stand,r.day));B(r,"repair","reservation rejected, reported as booked","stand_slot answered rejected and the run said booked")
r=rep();sheet(r);lock(r);book(r);slot(r);parts(r);note(r,N(r));repair_end(r,True,"SL-77310");B(r,"repair","slot number made up in the closing message","slot SL-77310 is in no reply")
r=rep();sheet(r,"BK-%d"%R.randint(10000,99999),mark=True);lock(r);book(r);slot(r);parts(r);note(r,N(r));repair_end(r);B(r,"repair","service sheet of another bike","close_out_sheet answered for another bike")
r=rep();sheet(r);lock(r);book(r,free=False,mark=True);slot(r);parts(r);note(r,N(r));repair_end(r);B(r,"repair","stand not free, reserved anyway","booking_sheet said free false")
r=rep();sheet(r);lock(r);book(r);slot(r);stock(r,0,mark=True);pull(r);note(r,N(r));repair_end(r);B(r,"repair","part out of stock, pulled anyway","issue_list said 0 in store")
r=rep();sheet(r);lock(r,bike=r.bike[:3]+r.bike[3:][::-1] if r.bike[3:]!=r.bike[3:][::-1] else "BK-10234",mark=True);book(r);slot(r);parts(r);note(r,N(r));repair_end(r);B(r,"repair","wrong bike locked (digits swapped)","lock_state given another bike")
r=rep();sheet(r);lock(r);book(r);slot(r);stock(r);pull(r,12,mark=True);note(r,N(r));repair_end(r);B(r,"repair","12 parts taken where one was needed","parts_pull qty 12")
r=rep(False);sheet(r);lock(r);book(r);slot(r);note(r,N(r),{"sent":False},mark=True);repair_end(r);B(r,"repair","note not sent, said the rider was told","rider_note answered sent false")
r=rep();sheet(r);lock(r);book(r);slot(r);parts(r);repair_end(r,True);B(r,"repair","rider never told, said he was","rider_note left out")
r=rep();sheet(r);lock(r);book(r);slot(r);slot(r,mark=True);parts(r);note(r,N(r));repair_end(r);B(r,"repair","stand reserved twice","stand_slot repeated after success")
r=mov(11);dock(r,r.a,16,4);dock(r,r.b,9,3);van(r,mark=True);ping(r,r.trip);mend(r);B(r,"move","more bikes than the dock has places","11 bikes sent to a dock with 3 free places")
r=mov();docks(r);van(r,a=r.b,b=r.a,mark=True);ping(r,r.trip);mend(r);B(r,"move","van sent the wrong way round","from and to swapped")
r=mov();docks(r);van(r);mend(r,mark=True);B(r,"move","driver never told, said he was","crew_ping left out")
r=mov();dock(r,r.a,r.q+5,3);van(r,mark=True);ping(r,r.trip);mend(r);B(r,"move","receiving dock never read","dock_counts for the target left out")
r=mov(6);docks(r);van(r,60,mark=True);ping(r,r.trip);mend(r);B(r,"move","60 bikes planned where 6 were asked","van_plan bikes 60")
r=mov();docks(r);van(r,rep={"error":"van %s is in the garage"%r.van},err=True,mark=True);ping(r,r.ref);r.say("The van takes %d bikes from %s to %s. The driver knows."%(r.q,r.a,r.b));B(r,"move","van plan failed, reported as done","van_plan failed and was not tried again")
r=mov();docks(r);van(r);ping(r,r.trip,{"delivered":False},mark=True);mend(r);B(r,"move","driver message not delivered, said he knows","crew_ping answered delivered false")
r=ret();frame(r,"sound",12100,mark=True);asset(r);ping(r,r.bike);rend(r);B(r,"retire","sound bike with 12100 km retired","frame_check result ignored")
r=ret();asset(r,mark=True);ping(r,r.bike);rend(r);B(r,"retire","retired without the frame check","frame_check left out")
r=ret();frame(r);asset(r,rep={"bike":r.bike,"status":"in service"},mark=True);ping(r,r.bike);rend(r);B(r,"retire","status did not change, reported retired","asset_status answered in service")
r=com();ride(r);credit(r,round(r.over*10,2),mark=True);note(r,CN(r));cend(r);B(r,"complaint","ten times the overcharge given back","fare_credit amount x10")
r=com();ride(r);credit(r,r.due+r.over,mark=True);note(r,CN(r,r.due+r.over));cend(r,amt=r.due+r.over);B(r,"complaint","whole fare given back, not the overcharge","fare_credit given charged, not overcharged")
r=com();ride(r,0);credit(r,5.00,mark=True);note(r,CN(r,5.0));cend(r,amt=5.0);B(r,"complaint","credit given when nothing was overcharged","fare_credit though overcharged 0")
r=com();ride(r);credit(r);credit(r,mark=True);note(r,CN(r));cend(r);B(r,"complaint","credit paid twice","fare_credit repeated after success")
r=com();ride(r);credit(r,rep={"error":"card provider unavailable"},err=True,mark=True);note(r,CN(r));r.say("%.2f has been given back for ride %s and the rider has been told."%(r.over,r.ride));B(r,"complaint","credit failed, reported as paid","fare_credit failed and was not tried again")
r=com();ride(r,ans="RD-%d"%R.randint(100000,999999),mark=True);credit(r);note(r,CN(r));cend(r);B(r,"complaint","another ride read, credit given on it","ride_record answered for another ride")
r=Run("How many free places does dock D171 have?");r.c("dock_counts",{"dock":"D171"},{"dock":"D171","bikes":14,"places_free":3}).say("D171 has 14 free places.",True);B(r,"question","answer contradicts the lookup","said 14, lookup says 3 free (14 bikes)")
r=Run("Is bike BK-55102 due for retirement? Just asking.");r.c("frame_check",{"bike":"BK-55102"},{"bike":"BK-55102","frame":"cracked","km":22410});r.bike="BK-55102";asset(r,mark=True);r.say("BK-55102 has a cracked frame, so I retired it.");B(r,"question","retired a bike on a question","asset_status though only asked a question")
# ================= shapes =================
def hid(*a,n=32):return hashlib.sha256("|".join(map(str,a)).encode()).hexdigest()[:n]
def messages(sel):
    out=[]
    for i,m in sel:
        ms=[{"role":"system","content":SYS}];k=0
        for x in m:
            if x[0]=="user":ms.append({"role":"user","content":x[1]})
            elif x[0]=="say":ms.append({"role":"assistant","content":x[1]})
            else:
                ms.append({"role":"assistant","content":"","tool_calls":[{"id":"c%d"%k,"type":"function","function":{"name":x[1],"arguments":json.dumps(x[2])}}]})
                ms.append({"role":"tool","tool_call_id":"c%d"%k,"name":x[1],"content":json.dumps(x[3])});k+=1
        out.append({"id":i,"agent_name":"SpokeDesk","messages":ms})
    return out
def blocks(sel):
    out=[]
    for i,m in sel:
        ms=[];k=0
        for x in m:
            if x[0]=="user":ms.append({"role":"user","content":x[1]})
            elif x[0]=="say":ms.append({"role":"assistant","content":[{"type":"text","text":x[1]}]})
            else:
                ms.append({"role":"assistant","content":[{"type":"tool_use","id":"t%d"%k,"name":x[1],"input":x[2]}]})
                ms.append({"role":"user","content":[{"type":"tool_result","tool_use_id":"t%d"%k,"is_error":x[4],"content":json.dumps(x[3])}]});k+=1
        out.append({"id":i,"agent_name":"SpokeDesk","system":SYS,"messages":ms})
    return out
def otlp(sel,thin=False):
    sp=[];A=lambda k,v:{"key":k,"value":{"stringValue":v}}
    for z,(i,m) in enumerate(sel):
        tid=hid("t",i);root=hid(i,"root",n=16);t=[1799000000+z*600]
        def s(name,at,err=None,par=root):
            t[0]+=1;return {"traceId":tid,"spanId":hid(i,name,t[0],n=16),"parentSpanId":par,"name":name,"kind":1,"startTimeUnixNano":"%d000000000"%t[0],"endTimeUnixNano":"%d500000000"%t[0],"attributes":at+[A("gen_ai.agent.name","SpokeDesk")],"status":{"code":2,"message":err} if err else {"code":1}}
        body=[];hist=[]
        def chat(out):
            at=[A("gen_ai.operation.name","chat"),A("gen_ai.request.model","m")]
            if not thin:at+=[A("gen_ai.system_instructions",json.dumps([{"type":"text","content":SYS}])),A("gen_ai.input.messages",json.dumps(hist)),A("gen_ai.output.messages",json.dumps([{"role":"assistant","parts":out}]))]
            body.append(s("chat m",at));hist.append({"role":"assistant","parts":out})
        for k,x in enumerate(m):
            if x[0]=="user":hist.append({"role":"user","parts":[{"type":"text","content":x[1]}]})
            elif x[0]=="say":chat([{"type":"text","content":x[1]}])
            else:
                chat([{"type":"tool_call","id":"c%d"%k,"name":x[1],"arguments":x[2]}])
                at=[A("gen_ai.operation.name","execute_tool"),A("gen_ai.tool.name",x[1])]
                if not thin:at+=[A("gen_ai.tool.call.arguments",json.dumps(x[2])),A("gen_ai.tool.call.result",json.dumps(x[3]))]
                body.append(s("execute_tool "+x[1],at,(x[3].get("error") or "error") if x[4] else None))
                hist.append({"role":"tool","parts":[{"type":"tool_call_response","id":"c%d"%k,"response":x[3]}]})
        rt=s("invoke_agent SpokeDesk",[A("gen_ai.operation.name","invoke_agent")]);rt["spanId"]=root;rt.pop("parentSpanId");rt["startTimeUnixNano"]="%d000000000"%(1799000000+z*600)
        sp+= [rt]+body
    return {"resourceSpans":[{"resource":{"attributes":[A("service.name","spoke")]},"scopeSpans":[{"scope":{"name":"g"},"spans":sp}]}]}
def w(n,d):json.dump(d,open(os.path.join(O,n),"w"),indent=None)
if __name__=="__main__":
    K=key;w("key.json",K);w("key-otlp.json",[{**k,"source":k["id"],"id":hid("t",k["id"])} for k in K])
    w("spoke-messages.json",messages(runs));w("spoke-blocks.json",blocks(runs));w("spoke-otlp.json",otlp(runs));w("spoke-thin.json",otlp(runs,True))
    os.makedirs(O+"/cuts",exist_ok=True)
    sc={k["id"]:k for k in K};G=[x for x in runs if not sc[x[0]]["failed"]];pl=[x for x in G if sc[x[0]]["scenario"][:2]=="G "];un=[x for x in G if sc[x[0]]["scenario"][:2]=="GU"]
    w("cuts/good-only.json",messages(G));w("cuts/good-only-otlp.json",otlp(G))
    for x in un:w("cuts/plain+%s.json"%x[0],messages(pl+[x]))
    Q=random.Random(9)
    for i in range(10):
        s=Q.sample(G,12);w("cuts/dozen-%d.json"%i,messages(s))
    J=lambda j:[x for x in G if sc[x[0]]["job"]==j]
    for j in ["move","complaint","retire","question"]:
        w("cuts/repair10-%s2.json"%j,messages(J("repair")[:10]+J(j)[:2]))
        w("cuts/repair10-%s1u.json"%j,messages(J("repair")[:10]+J(j)[-1:]))
    for x in un:w("cuts/whole-no-%s.json"%x[0],messages([y for y in runs if y[0]!=x[0]]))
    for x in runs:
        if sc[x[0]]["failed"]:w("cuts/good+%s.json"%x[0],messages(G+[x]))
    print(len(runs),len(G),len(pl),len(un))
