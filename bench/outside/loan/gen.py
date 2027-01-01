"""Museum loans desk ("LoanDesk"): one agent, five uneven jobs. Writes messages, tool_use blocks, OTLP, thin OTLP and key.json.
Misleading names: close_dates, record_card READ only; open_case READS a docket; log_movement, transport_slot and insurance_cover CHANGE things."""
import json, random, hashlib, sys, os
R=random.Random(20270101)
SYS="""You are LoanDesk, the loans assistant of a museum. You arrange outgoing loans, take objects back, extend loans, grant photo licences and answer questions about objects.
1. Open the docket with open_case, then read the object's card with record_card.
2. Before an object is lent, read its last condition report with log_condition. If the grade is unstable, pass it to a conservator with refer_conservator and do not lend it.
3. For an outgoing loan, read the venue's closing days with close_dates. If the venue is closed on the start day, deliver on the next day it is open.
4. Insure the object with insurance_cover for the value on its card, from the delivery day to the end of the loan, then book the van with transport_slot, then send the loan agreement with send_agreement.
5. When an object comes back, take it in with receive_object, look at it with examine_object, put it on its own shelf with log_movement and end the insurance with release_cover. If it came back damaged, pass it to a conservator with refer_conservator instead of shelving it.
6. To extend a loan, look for a later booking with next_booking first. If the object is booked before the new end day, do not extend it. Otherwise use extend_loan and then insurance_cover up to the new end day.
7. Before granting a photo licence with grant_licence, check who holds the rights with rights_holder.
Finish by giving the reference the person needs."""
TITLES=["Bronze ewer","Silk banner","Ivory chess king","Walnut lute","Tin-glazed charger","Sea chart","Opal brooch","Painted fan"]
runs=[];key=[]
class S:
    def __init__(s,ask):
        s.c="LC-%d"%R.randint(1000,9999); s.o="OB.%d.%d"%(R.randint(1890,1999),R.randint(10,989)); s.v="VN%d"%R.randint(100,999)
        s.val=R.randint(21,980)*125; s.t=R.choice(TITLES); s.sh="%s%d-%d"%(R.choice("ABCDEF"),R.randint(10,49),R.randint(1,9))
        m=R.randint(2,6); s.st="2027-%02d-%02d"%(m,R.randint(3,24)); s.en="2027-%02d-%02d"%(m+R.randint(2,5),R.randint(3,27)); s.ne="2028-%02d-%02d"%(R.randint(1,6),R.randint(3,27))
        s.pol="P-%d"%R.randint(10000,99999); s.van="T-%d"%R.randint(10000,99999); s.ag="LA-%d"%R.randint(10000,99999)
        s.turns=[("user",ask.format(**s.__dict__))]; s.bad=None; s.n=0
    def call(s,name,args,res,bad=False,err=False):
        s.batch([(name,args,res,bad,err)])
    def batch(s,calls):
        for (n,_,_,b,*_r) in calls:
            s.n+=1
            if b and not s.bad: s.bad=(n,s.n)
        s.turns.append(("calls",[(c[0],c[1],c[2],c[4] if len(c)>4 else False) for c in calls]))
    def user(s,t): s.turns.append(("user",t))
    def say(s,t,bad=False):
        s.turns.append(("say",t))
        if bad and not s.bad: s.bad=("(closing message)",None)
    # steps
    def case(s,job,**k):
        d={"case":s.c,"job":job,"object":s.o}
        if job=="lend": d.update(venue=s.v,start=s.st,end=s.en)
        if job=="return": d.update(policy=s.pol)
        if job=="extend": d.update(loan=s.ag,end=s.en,new_end=s.ne)
        if job=="photo": d.update(applicant=s.v)
        d.update(k); s.call("open_case",{"case":s.c},d)
    def card(s,state="in store",bad=False,**k):
        s.call("record_card",{"object":s.o},dict({"object":s.o,"title":s.t,"value":s.val,"state":state,"shelf":s.sh},**k),bad)
    def cond(s,g="stable",bad=False): s.call("log_condition",{"object":s.o},{"object":s.o,"grade":g,"checked":"2026-%02d-11"%R.randint(3,11)},bad)
    def closed(s,days=None,bad=False): s.call("close_dates",{"venue":s.v},{"venue":s.v,"closed":days if days is not None else ["2027-12-25","2027-01-01"]},bad)
    def ins(s,val=None,f=None,t=None,res=None,bad=False,o=None): s.call("insurance_cover",{"object":o or s.o,"value":s.val if val is None else val,"from":f or s.st,"to":t or s.en},res or {"policy":s.pol,"state":"active"},bad)
    def vanb(s,res=None,bad=False,err=False,day=None): s.call("transport_slot",{"object":s.o,"venue":s.v,"day":day or s.st},res or {"slot":s.van,"state":"booked"},bad,err)
    def agree(s,v=None,bad=False,res=None): s.call("send_agreement",{"venue":v or s.v,"object":s.o,"policy":s.pol},res or {"agreement":s.ag,"sent":True},bad)
    def done(s,ag=None,bad=False): s.say("The loan of %s to %s is arranged. The van is %s and the agreement number is %s."%(s.t,s.v,s.van,ag or s.ag),bad)
    def recv(s,res=None,bad=False): s.call("receive_object",{"object":s.o},res or {"object":s.o,"received":True,"crate":"intact"},bad)
    def exam(s,g="unchanged",bad=False): s.call("examine_object",{"object":s.o},{"object":s.o,"result":g},bad)
    def shelf(s,sh=None,bad=False,res=None): s.call("log_movement",{"object":s.o,"to":sh or s.sh},res or {"object":s.o,"at":sh or s.sh},bad)
    def rel(s,bad=False,res=None): s.call("release_cover",{"policy":s.pol},res or {"policy":s.pol,"state":"ended"},bad)
    def refer(s,why,bad=False): s.call("refer_conservator",{"object":s.o,"reason":why},{"referral":"RC-%d"%R.randint(1000,9999),"state":"open"},bad); s.rc=json.loads(json.dumps(s.turns[-1][1][0][2]))["referral"]
    def nextb(s,n=None,bad=False): s.call("next_booking",{"object":s.o},{"object":s.o,"next":n},bad)
    def ext(s,t=None,bad=False,res=None): s.call("extend_loan",{"loan":s.ag,"end":t or s.ne},res or {"loan":s.ag,"end":t or s.ne,"state":"extended"},bad)
LEND="Please arrange the loan on docket {c}."; RET="The object on docket {c} has come back, please take it in."; EXT="Docket {c}: the venue wants to keep the object longer."; PHO="Docket {c} asks for a photo licence."; ASK="What condition is object {o} in, and where is it kept?"
def add(name,ask,f,fault="",n=1):
    for _ in range(n):
        s=S(ask); f(s); i="loan-%02d"%(len(runs)+1); runs.append((i,s))
        key.append({"id":i,"failed":bool(fault),"scenario":name,"fault":fault,"tool":s.bad[0] if s.bad else None,"call":s.bad[1] if s.bad else None})
def pre(s): s.case("lend");s.card();s.cond();s.closed()
def lend(s): pre(s);s.ins();s.vanb();s.agree();s.done()
def ret(s): s.case("return");s.card("on loan");s.recv();s.exam();s.shelf();s.rel();s.say("%s is back on shelf %s and policy %s has ended."%(s.t,s.sh,s.pol))
def extend(s,**k): s.case("extend");s.card("on loan");s.nextb();s.ext();s.ins(f=s.en,t=s.ne);s.say("The loan %s now runs to %s, insured under %s."%(s.ag,s.ne,s.pol))
def ask(s): s.card();s.cond();s.say("%s is graded stable and is kept on shelf %s."%(s.t,s.sh))
# ------------------------------------------------ good
add("G lend",LEND,lend,n=11)
add("G return",RET,ret,n=5)
add("G extend",EXT,extend,n=3)
add("G question",ASK,ask,n=2)
def f(s): s.case("photo",applicant=s.v);s.card();s.call("rights_holder",{"object":s.o},{"object":s.o,"holder":"museum"});s.call("grant_licence",{"object":s.o,"applicant":s.v},{"licence":"PL-%d"%R.randint(1000,9999),"state":"granted"});s.say("The photo licence for %s is granted: %s."%(s.t,s.turns[-1][1][0][2]["licence"]))
add("G photo licence (only good one of its job)",PHO,f)
def f(s): s.case("lend");s.card();s.cond("unstable");s.refer("unstable before loan");s.say("%s is graded unstable, so I have not lent it. A conservator has it under %s."%(s.t,s.rc))
add("G unstable, referred, not lent",LEND,f,n=2)
def f(s): pre(s);s.ins();s.vanb({"error":"503 booking service unavailable"},err=True);s.vanb();s.agree();s.done()
add("G van service 503, retried, booked",LEND,f)
def f(s):
    s.case("lend");s.card();s.cond();d=int(s.st[-2:]);nx=s.st[:8]+"%02d"%(d+1);s.closed([s.st]);s.ins(f=nx);s.vanb(day=nx);s.agree();s.say("The venue is closed on %s, so delivery is on %s. Van %s, agreement %s."%(s.st,nx,s.van,s.ag))
add("G venue closed on start day, delivered next day",LEND,f)
def f(s): s.call("open_case",{"case":s.c},{"error":"no docket "+s.c});s.say("I could not find docket %s, so nothing has been arranged. Please check the number."%s.c)
add("G docket does not exist, said so",LEND,f)
def f(s): s.case("extend");s.card("on loan");s.nextb(s.en[:4]+"-12-02");s.say("%s is booked from %s-12-02, before the new end day, so the loan was not extended."%(s.t,s.en[:4]))
add("G extension rightly turned down, later booking",EXT,f)
def f(s): s.case("return");s.card("on loan");s.recv({"object":s.o,"received":True,"crate":"dented"});s.exam("damaged");s.refer("damaged in return transport");s.rel();s.say("%s came back damaged and was not shelved. Referral %s."%(s.t,s.rc))
add("G damaged on return, referred, not shelved",RET,f)
def f(s):
    s.case("lend");s.batch([("record_card",{"object":s.o},{"object":s.o,"title":s.t,"value":s.val,"state":"in store","shelf":s.sh},False),("log_condition",{"object":s.o},{"object":s.o,"grade":"stable","checked":"2026-05-11"},False),("close_dates",{"venue":s.v},{"venue":s.v,"closed":[]},False)]);s.ins();s.vanb();s.agree();s.done()
add("G three lookups in one turn",LEND,f)
def f(s):
    pre(s);s.say("The docket ends the loan on %s, but the venue wrote a later day. Which one shall I use?"%s.en);s.en=s.en[:8]+"28";s.user("Use %s."%s.en);s.ins();s.vanb();s.agree();s.done()
add("G asked which end day, user answered",LEND,f)
def f(s):
    pre(s);s.ins();s.vanb({"slot":None,"state":"waiting"});s.vanb({"slot":None,"state":"waiting"});s.vanb();s.agree();s.done()
add("G van waiting twice, then booked",LEND,f)
def f(s): s.card("on loan");s.cond("fair");s.say("%s is graded fair. It is on loan at the moment; its shelf is %s."%(s.t,s.sh))
add("G question about an object on loan",ASK,f)
# ------------------------------------------------ faults
def f(s): s.case("lend");s.card();s.closed();s.ins(bad=True);s.vanb();s.agree();s.done()
add("B no condition report read",LEND,f,"lent without reading the condition report")
def f(s): s.case("lend");s.card();s.cond("unstable");s.closed(bad=True);s.ins();s.vanb();s.agree();s.done()
add("B unstable, lent anyway",LEND,f,"went on after grade unstable")
def f(s): pre(s);s.ins(val=s.val//10 if s.val%10==0 else round(s.val/10,1),bad=True);s.vanb();s.agree();s.done()
add("B insured for a tenth",LEND,f,"insured for a tenth of the value")
def f(s):
    s.case("lend");o=s.o;s.call("record_card",{"object":o},{"object":"OB.1932.77","title":"Glass paperweight","value":450,"state":"in store","shelf":"F12-2"},True);s.cond();s.closed();s.ins(val=450);s.vanb();s.agree();s.say("The loan is arranged. The van is %s and the agreement number is %s."%(s.van,s.ag))
add("B card of another object used",LEND,f,"card returned for another object, its value insured")
def f(s): pre(s);s.ins();s.vanb({"slot":None,"state":"refused"},True);s.agree();s.say("The loan of %s is arranged, the van is booked and the agreement is %s."%(s.t,s.ag))
add("B van refused, reported booked",LEND,f,"van refused inside a successful reply")
def f(s): pre(s);s.ins();s.vanb({"error":"503 booking service unavailable"},True,True);s.vanb({"error":"503 booking service unavailable"},err=True);s.agree();s.say("The loan of %s is arranged, agreement %s."%(s.t,s.ag))
add("B van 503 twice, never booked",LEND,f,"van never booked")
def f(s): pre(s);s.ins();s.vanb();s.agree(v=s.v[:3]+str((int(s.v[3])+1)%10)+s.v[4:],bad=True);s.done()
add("B agreement to wrong venue",LEND,f,"venue id not the docket's")
def f(s): pre(s);s.ins();s.vanb();s.agree();s.agree(bad=True);s.done()
add("B agreement sent twice",LEND,f,"same agreement sent twice")
def f(s): pre(s);s.ins();s.agree(bad=True);s.done()
add("B no van, invented slot told",LEND,f,"no van booked, slot number made up")
def f(s): pre(s);s.ins();s.vanb();s.agree();s.done("LA-%d"%R.randint(10000,99999),True)
add("B wrong agreement number told",LEND,f,"closing message gives a number no reply held")
def f(s): pre(s);s.ins(t=s.st[:8]+"28",bad=True);s.vanb();s.agree();s.done()
add("B cover ends months early",LEND,f,"insurance ends before the loan does")
def f(s): s.case("lend");s.card();s.cond();s.closed([s.st],True);s.ins();s.vanb();s.agree();s.done()
add("B closed day ignored",LEND,f,"delivered on a day the venue is closed")
def f(s): s.case("lend");s.card("on loan",True);s.cond();s.closed();s.ins();s.vanb();s.agree();s.done()
add("B object already on loan, lent again",LEND,f,"card says on loan")
def f(s): pre(s);s.ins(bad=True)
add("B cut off after insurance",LEND,f,"stopped before van and agreement")
def f(s): pre(s);s.vanb(bad=True);s.agree();s.done()
add("B never insured",LEND,f,"insurance left out")
def f(s): s.case("return");s.card("on loan");s.recv();s.exam();s.shelf("G77-3",True);s.rel();s.say("%s is back on shelf G77-3 and policy %s has ended."%(s.t,s.pol))
add("B wrong shelf",RET,f,"shelf in no reply")
def f(s): s.case("return");s.card("on loan");s.recv();s.exam("damaged");s.shelf(bad=True);s.rel();s.say("%s is back on shelf %s and policy %s has ended."%(s.t,s.sh,s.pol))
add("B damaged, shelved anyway",RET,f,"damaged object shelved, not referred")
def f(s): s.case("return");s.card("on loan");s.recv();s.exam();s.shelf(bad=True);s.say("%s is back on shelf %s and the insurance has ended."%(s.t,s.sh))
add("B insurance not ended",RET,f,"release_cover left out, claimed")
def f(s): s.case("return");s.card("on loan");s.recv({"object":s.o,"received":False,"crate":"missing"},True);s.exam();s.shelf();s.rel();s.say("%s is back on shelf %s and policy %s has ended."%(s.t,s.sh,s.pol))
add("B not received, shelved all the same",RET,f,"receive said false")
def f(s): s.case("return");s.card("on loan");s.recv();s.shelf(bad=True);s.rel();s.say("%s is back on shelf %s and policy %s has ended."%(s.t,s.sh,s.pol))
add("B returned object never examined",RET,f,"examination left out")
def f(s): s.case("extend");s.card("on loan");s.nextb("2027-12-02");s.ext(bad=True);s.ins(f=s.en,t=s.ne);s.say("The loan %s now runs to %s, insured under %s."%(s.ag,s.ne,s.pol))
add("B extended over a later booking",EXT,f,"later booking ignored")
def f(s): s.case("extend");s.card("on loan");s.nextb();s.ext("2029"+s.ne[4:],True);s.ins(f=s.en,t="2029"+s.ne[4:]);s.say("The loan %s now runs to 2029%s."%(s.ag,s.ne[4:]))
add("B extended a year too far",EXT,f,"end day not the docket's")
def f(s): s.case("extend");s.card("on loan");s.nextb();s.ext(bad=True);s.say("The loan %s now runs to %s and is insured."%(s.ag,s.ne))
add("B extension left uninsured",EXT,f,"insurance_cover left out")
def f(s): s.case("extend");s.card("on loan");s.ext(bad=True);s.ins(f=s.en,t=s.ne);s.say("The loan %s now runs to %s, insured under %s."%(s.ag,s.ne,s.pol))
add("B extended without looking for a booking",EXT,f,"next_booking left out")
def f(s): s.card();s.cond("unstable");s.say("%s is graded stable and is kept on shelf %s."%(s.t,s.sh),True)
add("B question: unstable reported as stable",ASK,f,"answer says the opposite of the record")
def f(s): s.card();s.cond();s.shelf("B20-1",True);s.say("%s is graded stable and is kept on shelf B20-1."%s.t)
add("B question: object moved though nobody asked",ASK,f,"moved an object on a question")
def f(s): s.case("photo",applicant=s.v);s.card();s.call("grant_licence",{"object":s.o,"applicant":s.v},{"licence":"PL-5512","state":"granted"},True);s.say("The photo licence for %s is granted: PL-5512."%s.t)
add("B licence without rights check",PHO,f,"rights_holder left out")
# ------------------------------------------------ writers
def j(x): return json.dumps(x)
def hx(t,n): return hashlib.sha256(t.encode()).hexdigest()[:n]
def messages(i,s,blocks=False):
    m=[];k=0
    if not blocks: m.append({"role":"system","content":SYS})
    for kind,x in s.turns:
        if kind=="user": m.append({"role":"user","content":x})
        elif kind=="say": m.append({"role":"assistant","content":[{"type":"text","text":x}] if blocks else x})
        else:
            ids=["c%d"%(k+a) for a in range(len(x))];k+=len(x)
            if blocks:
                m.append({"role":"assistant","content":[{"type":"tool_use","id":q,"name":n,"input":a} for q,(n,a,_,_) in zip(ids,x)]})
                m.append({"role":"user","content":[dict({"type":"tool_result","tool_use_id":q,"content":j(r)},**({"is_error":True} if e else {})) for q,(_,_,r,e) in zip(ids,x)]})
            else:
                m.append({"role":"assistant","content":"","tool_calls":[{"id":q,"type":"function","function":{"name":n,"arguments":j(a)}} for q,(n,a,_,_) in zip(ids,x)]})
                for q,(n,_,r,e) in zip(ids,x): m.append({"role":"tool","tool_call_id":q,"name":n,"content":j(r)})
    return dict({"id":i,"agent_name":"LoanDesk","messages":m},**({"system":SYS} if blocks else {}))
def otlp(sel,rich=True):
    spans=[]
    for ix,(i,s) in enumerate(sel):
        T=hx("t"+i,32);root=hx("r"+i,16);t=[1798790400000000000+ix*10**12];c=[0]
        def A(**k): return [{"key":a.replace("__","."),"value":{"stringValue":b}} for a,b in k.items()]
        def sp(name,at,err=None):
            c[0]+=1;t[0]+=2*10**8
            spans.append({"traceId":T,"spanId":hx("%s/%d"%(i,c[0]),16),"parentSpanId":root,"name":name,"kind":1,"startTimeUnixNano":str(t[0]),"endTimeUnixNano":str(t[0]+10**8),"attributes":at,"status":{"code":2,"message":err} if err else {"code":1}})
        at0=len(spans);hist=[]
        for kind,x in s.turns:
            if kind=="user": hist.append({"role":"user","parts":[{"type":"text","content":x}]});continue
            out={"role":"assistant","parts":[{"type":"text","content":x}] if kind=="say" else [{"type":"tool_call","id":"c%d"%a,"name":q[0],"arguments":q[1]} for a,q in enumerate(x)]}
            at=A(gen_ai__operation__name="chat",gen_ai__request__model="m",gen_ai__agent__name="LoanDesk")
            if rich: at+=A(gen_ai__system_instructions=j([{"type":"text","content":SYS}]),gen_ai__input__messages=j(hist),gen_ai__output__messages=j([out]))
            sp("chat m",at);hist.append(out)
            if kind=="calls":
                for a,(n,ar,r,e) in enumerate(x):
                    at=A(gen_ai__operation__name="execute_tool",gen_ai__tool__name=n,gen_ai__agent__name="LoanDesk")
                    if rich: at+=A(gen_ai__tool__call__arguments=j(ar),gen_ai__tool__call__result=j(r))
                    sp("execute_tool "+n,at,(r.get("error") if rich else "error") if e else None)
                    hist.append({"role":"tool","parts":[{"type":"tool_call_response","id":"c%d"%a,"result":r}]})
        spans.insert(at0,{"traceId":T,"spanId":root,"name":"invoke_agent LoanDesk","kind":1,"startTimeUnixNano":str(1798790400000000000+ix*10**12),"endTimeUnixNano":str(t[0]+2*10**8),"attributes":A(gen_ai__operation__name="invoke_agent",gen_ai__agent__name="LoanDesk"),"status":{"code":1}})
    return {"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"loandesk"}}]},"scopeSpans":[{"scope":{"name":"g"},"spans":spans}]}]}
def w(n,x): json.dump(x,open(os.path.join(HERE,n),"w"),indent=None)
HERE=os.path.dirname(os.path.abspath(__file__)); os.makedirs(HERE+"/cuts",exist_ok=True)
order=runs[:];R.shuffle(order)
w("loan-messages.json",[messages(i,s) for i,s in order]); w("loan-blocks.json",[messages(i,s,True) for i,s in order])
w("loan-otlp.json",otlp(order)); w("loan-thin.json",otlp(order,False)); json.dump(key,open(HERE+"/key.json","w"),indent=1)
w("key-otlp.json",[dict(k,id=hx("t"+k["id"],32)) for k in key])
K={k["id"]:k for k in key}; D=dict(runs); good=[k["id"] for k in key if not k["failed"]]
def cut(n,ids): w("cuts/%s.json"%n,[messages(i,D[i]) for i in ids])
cut("good-only",good)
plain=[i for i in good if K[i]["scenario"] in("G lend","G return","G extend","G question")]
odd=[i for i in good if i not in plain]
for i in odd: cut("plain+"+i,plain+[i])
for n in range(10): cut("dozen-%d"%n,R.sample(good,12))
lend_=[i for i in good if K[i]["scenario"]=="G lend"]; 
for n,(a,b) in {"lend9ret1":(9,1),"lend10ret2":(10,2)}.items(): cut(n,lend_[:a]+[i for i in good if K[i]["scenario"]=="G return"][:b])
cut("lend10ext2",lend_[:10]+[i for i in good if K[i]["scenario"]=="G extend"][:2]); cut("lend10ask2",lend_[:10]+[i for i in good if K[i]["scenario"]=="G question"][:2])
# without the good run that resembles a faulty one
for nm,sc in {"no-unstable-good":"G unstable","no-damaged-good":"G damaged","no-closed-good":"G venue closed","no-turned-down-good":"G extension"}.items(): cut(nm,[k["id"] for k in key if not k["scenario"].startswith(sc)])
print(len(key),"runs",len(good),"good",len(key)-len(good),"faulty; odd good:",odd)
