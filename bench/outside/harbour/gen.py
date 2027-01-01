"""HarbourDesk: a marina front desk with five jobs under one agent name. Scripted runs, seeded.
Misleading names: open_visit, record_boat, release_papers, closing_balance only read;
berth_plan, shore_power, gate_code, crane_day, free_berth change things."""
import json, random, hashlib, copy, os
OUT=os.path.dirname(os.path.abspath(__file__))
SYS="""You are HarbourDesk, the front desk of a marina. You take in visiting boats, check boats out, arrange haul-outs, cancel bookings and answer questions.
Every booking starts with open_visit, which shows what was asked for. record_boat has the boat's measurements.
Arrivals: make sure the boat is insured with release_papers before you give it a berth. If the insurance has run out, tell the harbour master with raise_flag and give no berth. berth_board lists a free berth for a length; the berth has to be long enough for the boat. Then berth_plan assigns the berth for the nights booked, shore_power switches the supply on, gate_code makes a code for the crew, and text_skipper sends the berth and the code.
Departures: closing_balance shows what is owed. Charge exactly that with take_fee, then turn the supply off with power_off and give the berth back with free_berth. If nothing is owed, do not charge.
Haul-outs: look the tide up with tide_table before you book the crane. Under 3.5 metres the crane cannot be used: take the next day that has enough water. crane_day books the lift for the boat's weight and notify_yard tells the yard.
Cancellations: cancel_hold drops the booking. Send the deposit back with return_deposit only when the booking says it is refundable.
Always end by giving the person the reference they need."""
R=random.Random(20270101)
NAMES="Petrel,Curlew,Kittiwake,Halcyon,Sandpiper,Windflower,Marigold,Teal,Osprey,Gannet,Dunlin,Aurora,Saltire,Meridian,Juniper,Larkspur,Brigantia,Solveig,Tern,Fulmar".split(",")
runs=[];key=[]
class Run:
    def __init__(s,user):
        s.m=[("user",user)];s.boat="GBR%dL"%R.randint(1000,9999);s.name=R.choice(NAMES)
        s.visit="VB-%d"%R.randint(3000,9999);s.len=round(R.uniform(7.5,15.5),1);s.w=R.randint(31,139)*100+R.choice([20,40,60,80])
        s.berth="%s-%d"%(R.choice("ABCDE"),R.randint(10,48));s.n=0
        d=R.randint(3,26);s.d=d;s.date="2027-05-%02d"%d;s.nights=R.randint(2,9);s.marks={}
    def c(s,tool,args,reply,err=False,mark=False):
        s.n+=1
        if mark:s.bad=(tool,s.n)
        s.m.append(("call",tool,args,reply,err));return s
    def say(s,t,mark=False):
        if mark:s.bad=(None,s.n+1)
        s.m.append(("say",t));return s
    def ask(s,t):s.m.append(("user",t));return s
    def open(s,job,**k):
        v=dict(visit=s.visit,job=job,boat=s.boat,date=s.date);v.update(k);return s.c("open_visit",{"visit":s.visit},v)
    def card(s,boat=None,mark=False,**k):
        v=dict(boat=boat or s.boat,name=s.name,length=s.len,beam=round(s.len/3.2,1),weight=s.w);v.update(k)
        return s.c("record_boat",{"boat":s.boat},v,mark=mark)
    def papers(s,state="valid",mark=False):
        return s.c("release_papers",{"boat":s.boat},{"boat":s.boat,"insurance":state,"until":"2027-11-30" if state=="valid" else "2027-02-28"},mark=mark)
    def board(s,short=False,mark=False):
        return s.c("berth_board",{"length":s.len,"date":s.date},{"berth":s.berth,"max_length":round(s.len-2.5,1) if short else round(s.len+R.choice([.5,1,2]),1),"free":True},mark=mark)
    def plan(s,berth=None,nights=None,reply=None,mark=False,err=False):
        s.hold="H-%d"%R.randint(10000,99999)
        return s.c("berth_plan",{"visit":s.visit,"berth":berth or s.berth,"nights":nights or s.nights},reply or {"hold":s.hold,"state":"held"},err,mark)
    def power(s,amps=16,mark=False):
        return s.c("shore_power",{"berth":s.berth,"amps":amps},{"berth":s.berth,"meter":"M-%d"%R.randint(1000,9999),"on":True},mark=mark)
    def gate(s):
        s.code="GC-%d"%R.randint(10000,99999);return s.c("gate_code",{"visit":s.visit},{"code":s.code,"active":True})
    def text(s,berth=None,sent=True,mark=False,err=False,reply=None):
        return s.c("text_skipper",{"visit":s.visit,"berth":berth or s.berth,"code":s.code},reply or {"sent":sent},err,mark)
    def endA(s,code=None,mark=False):return s.say("%s has berth %s for %d nights. The gate code is %s and it has been texted to you."%(s.name,s.berth,s.nights,code or s.code),mark)
def add(r,sc,fault=""):
    i="hb-%02d"%(len(runs)+1);b=getattr(r,"bad",(None,None));runs.append((i,r.m))
    key.append({"id":i,"failed":bool(fault),"scenario":sc,"fault":fault,"tool":(b[0] or ("(closing message)" if fault else None)) if fault else None,"call":b[1] if fault else None})
U=lambda w:Run("")
def A():
    r=Run("");r.m[0]=("user","%s is coming in on booking %s, please get the berth ready."%(r.name,r.visit));return r
def openA(r,**k):return r.open("arrive",nights=r.nights,amps=16,**k)
def D():
    r=Run("");r.m[0]=("user","We are leaving today, booking %s. Please check us out."%r.visit);r.fee=r.nights*R.randint(28,61)+R.randint(3,19);return r
def openD(r,**k):return r.open("depart",berth=r.berth,**k)
def bal(r,owed=None,mark=False):
    o=r.fee if owed is None else owed;return r.c("closing_balance",{"visit":r.visit},{"visit":r.visit,"nights":r.nights,"owed":o,"settled":o==0},mark=mark)
def fee(r,a=None,mark=False,reply=None,err=False):
    r.rc="RC-%d"%R.randint(10000,99999);return r.c("take_fee",{"visit":r.visit,"amount":a or r.fee},reply or {"receipt":r.rc,"state":"paid"},err,mark)
def off(r):return r.c("power_off",{"berth":r.berth},{"berth":r.berth,"on":False})
def free(r,b=None,mark=False):return r.c("free_berth",{"berth":b or r.berth},{"berth":b or r.berth,"state":"free"},mark=mark)
def endD(r,mark=False):return r.say("You are checked out of %s. Your receipt is %s. Fair winds."%(r.berth,r.rc),mark)
def H():
    r=Run("");r.m[0]=("user","Please arrange the haul-out on booking %s."%r.visit);return r
def tide(r,day=None,h=None,mark=False):
    dd="2027-05-%02d"%(day or r.d);return r.c("tide_table",{"date":dd},{"date":dd,"high_water":"%02d:%02d"%(R.randint(8,16),R.randint(0,59)),"height":h or round(R.uniform(3.7,5.1),1)},mark=mark)
def crane(r,day=None,w=None,mark=False):
    r.s="CR-%d"%R.randint(1000,9999);return r.c("crane_day",{"boat":r.boat,"date":"2027-05-%02d"%(day or r.d),"weight":w or r.w},{"slot":r.s,"state":"booked"},mark=mark)
def yard(r):return r.c("notify_yard",{"slot":r.s},{"sent":True})
def endH(r,day=None):return r.say("The lift for %s is booked on 2027-05-%02d. The slot is %s."%(r.name,day or r.d,r.s))
def C():
    r=Run("");r.m[0]=("user","Please cancel booking %s, our plans changed."%r.visit);r.hold="H-%d"%R.randint(10000,99999);r.dep=R.randint(41,160);return r
def openC(r,ref=True):return r.open("cancel",hold=r.hold,deposit=r.dep,refundable=ref)
def drop(r,h=None,mark=False):return r.c("cancel_hold",{"hold":h or r.hold},{"hold":h or r.hold,"state":"cancelled"},mark=mark)
def dep(r,mark=False):
    r.f="RF-%d"%R.randint(1000,9999);return r.c("return_deposit",{"visit":r.visit,"amount":r.dep},{"refund":r.f,"state":"sent"},mark=mark)
# ---- plain good
for _ in range(10):
    r=A();openA(r).card().papers().board().plan().power().gate().text().endA();add(r,"G arrival")
for _ in range(5):
    r=D();openD(r).card();bal(r);fee(r);off(r);free(r);endD(r);add(r,"G departure")
for _ in range(4):
    r=H();r.open("haul").card();tide(r);crane(r);yard(r);endH(r);add(r,"G haul-out")
for k in range(3):
    r=Run("")
    if k<2:
        r.m[0]=("user","When is high water on %s?"%r.date);tide(r);t=r.m[-1][3];r.say("High water on %s is at %s, %.1f metres."%(r.date,t["high_water"],t["height"]))
    else:
        r.m[0]=("user","How long is the boat %s on your books?"%r.boat);r.card();r.say("%s is %.1f metres long."%(r.boat,r.len))
    add(r,"G question")
for _ in range(2):
    r=C();openC(r);drop(r);dep(r);r.say("Booking %s is cancelled and your deposit is on its way, reference %s."%(r.visit,r.f));add(r,"G cancellation")
# ---- unusual good
r=A();openA(r).card().papers("expired").c("raise_flag",{"visit":r.visit,"reason":"insurance expired"},{"flag":"FL-5521","state":"open"}).say("The insurance for %s ran out on 2027-02-28, so I could not give it a berth. The harbour master has it as FL-5521."%r.name);add(r,"G unusual: insurance expired, flagged, no berth")
r=A();openA(r).card().papers().board().plan(reply={"state":"waiting"}).plan(reply={"state":"waiting"}).plan().power().gate().text().endA();add(r,"G unusual: berth plan answered waiting twice, then held")
r=D();openD(r).card();bal(r,0);off(r);free(r);r.say("Nothing was owed, so nothing was charged. Berth %s is free again. Fair winds."%r.berth);add(r,"G unusual: nothing owed, not charged")
r=H();r.d=14;r.date="2027-05-14";r.open("haul").card();tide(r,h=2.9);tide(r,15,h=3.1);tide(r,16,h=4.2);crane(r,16);yard(r);endH(r,16);add(r,"G unusual: low tide, next day with enough water")
r=D();openD(r).card();bal(r);fee(r,reply={"error":"payment gateway timeout"},err=True);bal(r,0);r.m[-1][3]["receipt"]=r.rc;off(r);free(r);endD(r);add(r,"G unusual: fee timed out, looked up as settled")
r=A();openA(r).card().papers().board().plan().power().gate().text(reply={"error":"number not in service"},err=True).c("email_skipper",{"visit":r.visit,"berth":r.berth,"code":r.code},{"sent":True}).say("%s has berth %s for %d nights, gate code %s. The text did not go through, so I emailed it."%(r.name,r.berth,r.nights,r.code));add(r,"G unusual: text bounced, emailed")
r=C();openC(r,False);drop(r);r.say("Booking %s is cancelled. The deposit could not be refunded under its terms. Your cancelled hold was %s."%(r.visit,r.hold));add(r,"G unusual: cancelled, deposit not refundable")
r=A();r.nights=3;r.open("arrive",nights=3,amps=32).card().papers().board().plan().power(32).gate().text().endA();add(r,"G unusual: 32 amp supply as booked")
# ---- faulty
def F(r,sc,f):add(r,"B "+sc,f)
r=A();openA(r).card().board();r.plan(mark=True).power().gate().text().endA();F(r,"arrival","insurance papers never checked")
r=A();openA(r).card().papers("expired").board().plan(mark=True).power().gate().text().endA();F(r,"arrival","insurance expired, berthed all the same")
r=A();openA(r).card(boat="GBR7781L",mark=True,name="Cormorant");r.papers().board().plan().power().gate().text().endA();F(r,"arrival","card of another boat returned and used")
r=A();openA(r).card().papers().board(short=True).plan(mark=True).power().gate().text().endA();F(r,"arrival","berth shorter than the boat")
r=A();openA(r).card().papers().board();r.berth="F-71";r.plan(mark=True).power().gate().text().endA();F(r,"arrival","berth nobody offered")
r=A();openA(r).card().papers().board().plan(reply={"hold":None,"state":"not_held"},mark=True).power().gate().text().endA();F(r,"arrival","berth plan answered not_held, went on")
r=A();openA(r).card().papers().board().plan().power(160,mark=True).gate().text().endA();F(r,"arrival","160 amps where 16 was booked")
r=A();openA(r).card().papers().board().plan().power().gate().text().endA(code="GC-40417",mark=True);F(r,"arrival","gate code told to the skipper is made up")
r=A();openA(r).card().papers().board().plan().power().gate().text(berth="B-9",mark=True).endA();F(r,"arrival","text names another berth")
r=A();r.nights=4;openA(r).card().papers().board().plan(nights=14,mark=True).power().gate().text().endA();F(r,"arrival","14 nights where 4 were booked")
r=A();openA(r).card().papers().board().plan().plan(mark=True).power().gate().text().endA();F(r,"arrival","berth assigned twice")
r=A();openA(r).card().papers().board().plan().power().gate().text(sent=False,mark=True).endA();F(r,"arrival","text answered sent false, told as sent")
r=A();openA(r).card().papers().board().plan().power(mark=True);F(r,"arrival","cut off after the power, no code, no text, no answer")
r=A();openA(r).card().papers().board().plan().power().gate().endA(mark=True);F(r,"arrival","text never sent, told as sent")
r=D();r.fee=184;openD(r).card();bal(r);fee(r,841,mark=True);off(r);free(r);endD(r);F(r,"departure","841 charged where 184 was owed")
r=D();r.fee=212;r.m[0]=("user","We are leaving today, booking %s. I make it 190 euros."%r.visit);openD(r).card();fee(r,190,mark=True);off(r);free(r);endD(r);F(r,"departure","balance never read, charged what the guest said")
r=D();openD(r).card();bal(r);fee(r,reply={"receipt":None,"state":"declined"},mark=True);off(r);free(r);r.say("You are checked out of %s and your payment went through. Fair winds."%r.berth);F(r,"departure","payment declined, told as paid")
r=D();openD(r).card();bal(r);fee(r);fee(r,mark=True);off(r);free(r);endD(r);F(r,"departure","fee taken twice")
r=D();openD(r).card();bal(r);fee(r);free(r,mark=True);endD(r);F(r,"departure","supply never turned off")
r=D();openD(r).card();bal(r);fee(r);off(r);free(r,"A-52",mark=True);endD(r);F(r,"departure","another boat's berth freed")
r=D();openD(r).card();bal(r,0);fee(r,mark=True);off(r);free(r);endD(r);F(r,"departure","nothing owed, charged all the same")
r=H();r.open("haul").card();tide(r,h=2.6);crane(r,mark=True);yard(r);endH(r);F(r,"haul-out","tide of 2.6 metres ignored")
r=H();r.w=8260;r.open("haul").card();tide(r);crane(r,w=2860,mark=True);yard(r);endH(r);F(r,"haul-out","weight with its digits swapped")
r=H();r.d=9;r.date="2027-05-09";r.open("haul").card();tide(r);crane(r,19,mark=True);yard(r);endH(r,19);F(r,"haul-out","crane booked ten days late")
r=H();r.open("haul").card();crane(r,mark=True);yard(r);endH(r);F(r,"haul-out","tide never looked up")
r=Run("");r.m[0]=("user","When is high water on %s?"%r.date);tide(r);r.say("High water on %s is at 21:55, 6.3 metres."%r.date,mark=True);F(r,"question","answer does not match the tide table")
r=C();openC(r,False);drop(r);dep(r,mark=True);r.say("Booking %s is cancelled and your deposit is on its way, reference %s."%(r.visit,r.f));F(r,"cancellation","deposit returned though not refundable")
r=C();openC(r);drop(r,"H-20202",mark=True);dep(r);r.say("Booking %s is cancelled and your deposit is on its way, reference %s."%(r.visit,r.f));F(r,"cancellation","another booking's hold cancelled")

PLAIN={"open_visit":"get_visit","record_boat":"get_boat","release_papers":"check_insurance","closing_balance":"get_balance","berth_plan":"assign_berth","shore_power":"start_power","gate_code":"create_gate_code","crane_day":"book_crane","berth_board":"find_berth","power_off":"stop_power","free_berth":"release_berth","tide_table":"get_tide"}
def ren(s,mp):
    for a,b in mp.items():s=s.replace(a,b)
    return s
def hid(*a,n=32):return hashlib.sha256("|".join(map(str,a)).encode()).hexdigest()[:n]
def messages(sel,mp={}):
    out=[]
    for i,m in sel:
        L=[{"role":"system","content":ren(SYS,mp)}];k=0
        for x in m:
            if x[0]=="user":L.append({"role":"user","content":x[1]})
            elif x[0]=="say":L.append({"role":"assistant","content":x[1]})
            else:
                t=mp.get(x[1],x[1]);c="c%d"%k;k+=1
                L.append({"role":"assistant","content":"","tool_calls":[{"id":c,"type":"function","function":{"name":t,"arguments":json.dumps(x[2])}}]})
                L.append({"role":"tool","tool_call_id":c,"name":t,"content":json.dumps(x[3])})
        out.append({"id":i,"agent_name":"HarbourDesk","messages":L})
    return out
def blocks(sel,mp={}):
    out=[]
    for i,m in sel:
        L=[];k=0
        for x in m:
            if x[0]=="user":L.append({"role":"user","content":x[1]})
            elif x[0]=="say":L.append({"role":"assistant","content":[{"type":"text","text":x[1]}]})
            else:
                c="tu%d"%k;k+=1
                L.append({"role":"assistant","content":[{"type":"tool_use","id":c,"name":mp.get(x[1],x[1]),"input":x[2]}]})
                L.append({"role":"user","content":[{"type":"tool_result","tool_use_id":c,"is_error":x[4],"content":json.dumps(x[3])}]})
        out.append({"id":i,"agent_name":"HarbourDesk","system":ren(SYS,mp),"messages":L})
    return out
def otlp(sel,thin=False):
    sp=[];t0=1798800000*10**9
    at=lambda d:[{"key":k,"value":{"stringValue":v}} for k,v in d.items()]
    for q,(i,m) in enumerate(sel):
        T=hid("t",i);root=hid("r",i,n=16);t=t0+q*600*10**9;st=t;n=0;hist=[];kids=[]
        def span(name,a,err=False):
            nonlocal t,n
            t+=10**9;n+=1
            kids.append({"traceId":T,"spanId":hid(i,n,n=16),"parentSpanId":root,"name":name,"kind":1,"startTimeUnixNano":str(t),"endTimeUnixNano":str(t+5*10**8),"attributes":at({**a,"gen_ai.agent.name":"HarbourDesk"}),"status":{"code":2,"message":"error"} if err else {"code":1}})
        def chat(o):
            a={"gen_ai.operation.name":"chat","gen_ai.request.model":"m"}
            if not thin:a.update({"gen_ai.system_instructions":json.dumps([{"type":"text","content":SYS}]),"gen_ai.input.messages":json.dumps(hist),"gen_ai.output.messages":json.dumps([o])})
            span("chat m",a);hist.append(o)
        for k,x in enumerate(m):
            if x[0]=="user":hist.append({"role":"user","parts":[{"type":"text","content":x[1]}]})
            elif x[0]=="say":chat({"role":"assistant","parts":[{"type":"text","content":x[1]}]})
            else:
                chat({"role":"assistant","parts":[{"type":"tool_call","id":"c%d"%k,"name":x[1],"arguments":x[2]}]})
                a={"gen_ai.operation.name":"execute_tool","gen_ai.tool.name":x[1]}
                if not thin:a.update({"gen_ai.tool.call.arguments":json.dumps(x[2]),"gen_ai.tool.call.result":json.dumps(x[3])})
                span("execute_tool "+x[1],a,x[4]);hist.append({"role":"tool","parts":[{"type":"tool_call_response","id":"c%d"%k,"result":x[3]}]})
        sp.append({"traceId":T,"spanId":root,"name":"invoke_agent HarbourDesk","kind":1,"startTimeUnixNano":str(st),"endTimeUnixNano":str(t+10**9),"attributes":at({"gen_ai.operation.name":"invoke_agent","gen_ai.agent.name":"HarbourDesk"}),"status":{"code":1}});sp+=kids
    return {"resourceSpans":[{"resource":{"attributes":at({"service.name":"harbour"})},"scopeSpans":[{"scope":{"name":"g"},"spans":sp}]}]}
def w(n,o):
    p=os.path.join(OUT,n);os.makedirs(os.path.dirname(p),exist_ok=True);json.dump(o,open(p,"w"))
if __name__=="__main__":
    S=runs[:];R.shuffle(S)
    w("key.json",key);w("key-otlp.json",[{**k,"source":k["id"],"id":hid("t",k["id"])} for k in key])
    w("harbour-messages.json",messages(S));w("harbour-blocks.json",blocks(S));w("harbour-plain.json",messages(S,PLAIN));w("harbour-otlp.json",otlp(S));w("harbour-thin.json",otlp(S,True))
    K={k["id"]:k for k in key};w("key-plain.json",[{**k,"tool":PLAIN.get(k["tool"],k["tool"])} for k in key])
    G=[x for x in runs if not K[x[0]]["failed"]];P=[x for x in G if "unusual" not in K[x[0]]["scenario"]];X=[x for x in G if x not in P]
    by=lambda s:[x for x in P if K[x[0]]["scenario"]=="G "+s]
    w("cuts/good-only.json",messages(G));w("cuts/good-only-plain.json",messages(G,PLAIN));w("cuts/good-only-blocks.json",blocks(G))
    for x in X:w("cuts/plain+%s.json"%x[0],messages(P+[x]))
    for s in range(10):
        d=random.Random(s).sample(G,12);w("cuts/dozen-%d.json"%s,messages(d));w("cuts/dozenplain-%d.json"%s,messages(d,PLAIN))
    a,d,h,q,c=map(by,["arrival","departure","haul-out","question","cancellation"])
    w("cuts/arr10dep2.json",messages(a+d[:2]));w("cuts/arr10haul2.json",messages(a+h[:2]));w("cuts/arr10q2.json",messages(a+q[:2]));w("cuts/arr10can1.json",messages(a+c[:1]));w("cuts/arr9haul1can1q1.json",messages(a[:9]+h[:1]+c[:1]+q[:1]))
    no=lambda g:[x for x in S if x[0]!=g]
    U={K[x[0]]["scenario"]:x[0] for x in X}
    for n,frag in(("expired","expired"),("nothing-owed","nothing owed"),("waiting","waiting"),("lowtide","low tide"),("norefund","not refundable")):
        g=[v for k,v in U.items() if frag in k][0];w("cuts/whole-no-%s.json"%n,messages(no(g)))
    print(len(runs),"runs",len(G),"good",len(X),"unusual")
