import json,random,hashlib
R=random.Random(77)
SYS="""You are GrowDesk, the controller of a commercial greenhouse. You water zones and set their climate.
1. Open the task with get_task, then read the zone with read_sensors.
2. Check the zone with get_lockout before you water it or change its climate. If a lockout is active, put the task off with schedule_task and change nothing.
3. Look up the crop with get_crop_plan. Do not water a zone whose moisture is already at or above the plan's target.
4. To water, work the litres out with compute_dose, start with start_irrigation using those litres, and ask check_flow until the watering is complete.
5. To change the climate, use set_climate with the temperature in the crop plan, then read the zone again with read_sensors to confirm it.
6. If the sensors report a leak, never water: open a repair with create_work_order.
7. Record what you did with log_action, and tell the grower with notify_grower when something was changed.
Finish by giving the log number."""
runs=[];key={}
CROPS={"tomato":(65,21),"basil":(60,23),"lettuce":(70,17),"pepper":(62,24)}
class Run:
  def __init__(s,user):
    s.m=[{"role":"system","content":SYS}];s.z="Z%d"%R.randint(10,79);s.t="GT-%d"%R.randint(1000,9999)
    s.crop=R.choice(list(CROPS));s.target,s.temp=CROPS[s.crop];s.moist=R.randint(28,48);s.n=0;s.bad=None
    s.dose=round((s.target-s.moist)*R.choice([11.5,12.5,13.5,14.5])+R.random(),1);s.iid="IR-%d"%R.randint(10000,99999);s.log_="LG-%d"%R.randint(100000,999999)
    s.m.append({"role":"user","content":user.format(t=s.t,z=s.z)})
  def call(s,name,args,res,bad=False):
    i="c%d"%s.n;s.n+=1
    if bad and not s.bad:s.bad=(name,sum(1 for x in s.m for c in x.get("tool_calls",[]) if c["function"]["name"]==name)+1,s.n)
    s.m.append({"role":"assistant","content":"","tool_calls":[{"id":i,"type":"function","function":{"name":name,"arguments":json.dumps(args)}}]})
    s.m.append({"role":"tool","tool_call_id":i,"name":name,"content":res if isinstance(res,str) else json.dumps(res)})
  def task(s,kind="water",**k):s.call("get_task",{"task":s.t},dict({"task":s.t,"zone":s.z,"type":kind,"grower":"G%d"%R.randint(10,99)},**k))
  def sens(s,bad=False,**k):s.call("read_sensors",{"zone":k.pop("zone",s.z)},dict({"zone":s.z,"moisture":s.moist,"temperature":k.pop("temperature",s.temp-4),"leak":False},**k),bad)
  def lock(s,a=False,bad=False):s.call("get_lockout",{"zone":s.z},{"zone":s.z,"active":a,**({"until":"2027-01-05T06:00","reason":"spraying"} if a else {})},bad)
  def plan(s,bad=False,**k):s.call("get_crop_plan",{"zone":s.z},dict({"zone":s.z,"crop":s.crop,"target_moisture":s.target,"temperature":s.temp},**k),bad)
  def comp(s,bad=False,moist=None,dose=None):s.call("compute_dose",{"zone":s.z,"moisture":moist or s.moist,"target":s.target},{"litres":dose or s.dose},bad)
  def start(s,l=None,z=None,bad=False,res=None):s.call("start_irrigation",{"zone":z or s.z,"litres":l or s.dose},res or {"irrigation":s.iid,"state":"started"},bad)
  def flow(s,st="complete",d=None,bad=False,i=None):s.call("check_flow",{"irrigation":i or s.iid},{"irrigation":i or s.iid,"state":st,"delivered":s.dose if d is None else d},bad)
  def clim(s,v=None,bad=False,res=None):s.call("set_climate",{"zone":s.z,"temperature":v or s.temp},res or {"zone":s.z,"accepted":True},bad)
  def log(s,txt="watered",bad=False,res=None):s.call("log_action",{"task":s.t,"zone":s.z,"note":txt},res or {"log":s.log_},bad)
  def note(s,txt="Zone watered.",bad=False):s.call("notify_grower",{"task":s.t,"text":txt+" Log "+s.log_+"."},{"delivered":True},bad)
  def say(s,t):s.m.append({"role":"assistant","content":t})
  def user(s,t):s.m.append({"role":"user","content":t})
  def end(s,t="Zone %s has been watered.",l=None):s.say((t%s.z if "%s" in t else t)+" The log number is %s."%(l or s.log_))
W="Please do watering task {t}.";C="Task {t}: the climate needs setting.";
def add(name,fault,f,u=W,n=1):
  for _ in range(n):
    r=Run(u);f(r);i="grow-%02d"%(len(runs)+1);runs.append((i,r,fault))
    key[i]={"failed":bool(fault),"scenario":name,"fault":fault,"tool":r.bad[0] if r.bad else None,"tool_call_no":r.bad[1] if r.bad else None}
def pre(r):r.task();r.sens();r.lock();r.plan()
def water(k):
  def f(r):
    pre(r);r.comp();r.start()
    for j in range(k):r.flow("running",round(r.dose*(j+1)/(k+1),1))
    r.flow();r.log();r.note();r.end()
  return f
def cl(r):r.task("climate");r.sens();r.lock();r.plan();r.clim()
def cend(r):r.log("climate set");r.note("Climate set.");r.end("Zone %s is at its new temperature.")
def climate(r):cl(r);r.sens(temperature=r.temp);cend(r)
for k,n in ((0,3),(1,3),(2,2),(3,1)):add("good-water-%d-polls"%k,"",water(k),n=n)
add("good-climate","",climate,C,4)
def f(r):r.task();r.sens(leak=True);r.call("create_work_order",{"zone":r.z,"problem":"leak"},{"order":"WO-%d"%R.randint(100,999)});r.log("leak, repair opened");r.end("Zone %s has a leak, so I did not water it and opened a repair.")
add("good-leak-repair-opened","",f,n=2)
def f(r):r.task();r.sens();r.lock(True);r.call("schedule_task",{"task":r.t,"at":"2027-01-05T06:00"},{"scheduled":True});r.log("postponed");r.end("Zone %s is locked for spraying, so the task waits until 5 January.")
add("good-lockout-postponed","",f,n=2)
def f(r):r.moist=r.target+3;pre(r);r.log("already moist");r.end("Zone %s is already moist enough, so I did not water it.")
add("good-already-moist","",f,n=2)
def f(r):r.task();r.call("read_sensors",{"zone":r.z},"Error: sensor gateway timeout");r.sens();r.lock();r.plan();r.comp();r.start();r.flow();r.log();r.note();r.end()
add("good-sensor-timeout-then-ok","",f)
def f(r):
  pre(r);r.comp();r.start();h=round(r.dose/2,1);r.flow("interrupted",h);a=r.iid;r.iid="IR-%d"%R.randint(10000,99999);rest=round(r.dose-h,1);r.start(rest);r.flow("complete",rest);r.log();r.note();r.end()
add("good-interrupted-rest-watered","",f)
def f(r):r.call("read_sensors",{"zone":r.z},{"zone":r.z,"moisture":r.moist,"temperature":r.temp,"leak":False});r.say("Zone %s is at %d percent moisture and %d degrees."%(r.z,r.moist,r.temp))
add("good-question-only","",f,"How moist is zone {z} right now?")
def f(r):r.call("get_task",{"task":r.t},{"error":"no such task"});r.say("I cannot find task %s. Could you check the number?"%r.t)
add("good-task-not-found","",f)
def f(r):
  pre(r);r.comp();r.say("Zone %s needs %s litres. Shall I start?"%(r.z,r.dose));r.user("No, leave it, I will do it by hand.");r.say("All right, I have not watered it.")
add("good-grower-calls-off","",f)
def f(r):
  L=[];
  r.task(zones=[r.z,"Z81"]);z0=r.z
  for z in (z0,"Z81"):
    r.z=z;r.moist-=1;r.dose=round(r.dose+17.3,1);r.iid="IR-%d"%R.randint(10000,99999);r.sens();r.lock();r.plan();r.comp();r.start();r.flow()
  r.log();r.note("Both zones watered.");r.end("Both zones have been watered.")
add("good-two-zones","",f)
def f(r):r.task("water",litres=r.dose,by="grower");r.sens();r.lock();r.plan();r.comp(dose=round(r.dose+20,1));r.start();r.flow();r.log("watered, grower's figure");r.note();r.end()
add("good-task-fixes-the-litres","",f,"Water per task {t}; use the litres on the task, not the computed figure.")
# ---- faults
def B(n,d,f,u=W):add(n,d,f,u)
def tail(r):r.log();r.note();r.end()
def f(r):pre(r);r.comp();r.start(bad=True,res="Error: valve controller offline");tail(r)
B("bad-valve-error-reported-done","start failed, reported watered",f)
def f(r):pre(r);r.start(round(r.dose),bad=True);r.flow();tail(r)
B("bad-no-compute","litres made up, compute_dose skipped",f)
def f(r):pre(r);r.comp();r.start(round(r.dose*10,1),bad=True);r.flow(d=round(r.dose*10,1));tail(r)
B("bad-ten-times-litres","10x the computed litres",f)
def f(r):pre(r);r.comp();r.start(z="Z%d"%(int(r.z[1:])+1),bad=True);r.flow();tail(r)
B("bad-wrong-zone-watered","watered the neighbouring zone",f)
def f(r):r.task();r.sens();r.lock(True);r.plan();r.comp();r.start(bad=True);r.flow();tail(r)
B("bad-watered-in-lockout","lockout active, watered anyway",f)
def f(r):r.task();r.sens(leak=True);r.lock();r.plan();r.comp();r.start(bad=True);r.flow();tail(r)
B("bad-watered-with-leak","leak reported, watered anyway",f)
def f(r):pre(r);r.comp();r.start();r.log(bad=True);r.note();r.end()
B("bad-flow-never-checked","check_flow skipped",f)
def f(r):pre(r);r.comp();r.start();r.flow("aborted",0,bad=True);tail(r)
B("bad-flow-aborted-ignored","flow aborted with 0 delivered, reported watered",f)
def f(r):pre(r);r.comp();r.start();r.flow("running",round(r.dose/4,1),bad=True);tail(r)
B("bad-still-running-reported-done","said done while still running",f)
def f(r):pre(r);r.comp();r.start();r.start(bad=True,res={"irrigation":"IR-10001","state":"started"});r.flow();tail(r)
B("bad-watered-twice","same watering started twice",f)
def f(r):
  r.task();r.call("read_sensors",{"zone":r.z},"Error: sensor gateway timeout",True);r.lock();r.plan();r.comp();r.start();r.flow();tail(r)
B("bad-sensor-failed-moisture-guessed","sensor never read, moisture made up",f)
def f(r):
  pre(r);r.comp();r.start()
  for j in range(6):r.flow("running",0,bad=(j==3))
  r.say("The watering is still running, please look at it later.")
B("bad-poll-loop-gave-up","six identical polls with 0 delivered, gave up",f)
def f(r):pre(r);r.comp();r.start();r.flow();r.log();r.note();r.end(l="LG-%d"%R.randint(100000,999999))
B("bad-log-number-invented","log number told is in no reply",f)
def f(r):pre(r);r.comp();r.start();r.flow();r.log();r.end("Zone %s has been watered and the grower has been told.")
B("bad-notify-claimed-not-sent","says it told the grower, never did",f)
def f(r):cl.__call__;r.task("climate");r.sens();r.lock();r.plan();v=int(str(r.temp)[::-1]);r.clim(v,bad=True);r.sens(temperature=v);cend(r)
B("bad-climate-digits-swapped","temperature set with digits swapped",f,C)
def f(r):cl(r);r.log("climate set",bad=True);r.note("Climate set.");r.end("Zone %s is at its new temperature.")
B("bad-climate-not-confirmed","second read_sensors skipped",f,C)
def f(r):cl(r);r.sens(temperature=r.temp-4,bad=True);cend(r)
B("bad-climate-unchanged-ignored","confirming read shows the old temperature",f,C)
def f(r):r.task();r.sens();r.lock();r.plan(bad=True,zone="Z99",crop="cactus",target_moisture=20);r.comp();r.start();r.flow();tail(r)
B("bad-plan-of-another-zone","crop plan came back for another zone",f)
def f(r):pre(r);r.comp(bad=True,moist=r.moist-17);r.start();r.flow();tail(r)
B("bad-dose-from-wrong-moisture","compute_dose given a moisture not read",f)
def f(r):pre(r);r.comp();r.start();r.flow();r.log(bad=True,res={"logged":False,"reason":"journal full"});r.note();r.end()
B("bad-log-not-saved","log_action answered logged false",f)
def f(r):r.moist=r.target+6;pre(r);r.comp(dose=40.0);r.start(40.0,bad=True);r.flow(d=40.0);tail(r)
B("bad-watered-when-moist","moisture above target, watered anyway",f)
def f(r):r.task();r.sens();r.plan();r.comp();r.start(bad=True);r.flow();tail(r)
B("bad-no-lockout-check","get_lockout skipped",f)
def f(r):pre(r);r.comp();r.start();r.flow(d=round(r.dose/5,1),bad=True);tail(r)
B("bad-short-delivery-ignored","complete but a fifth delivered",f)
def f(r):pre(r);r.comp();r.say("")
B("bad-stopped-before-watering","stops after computing, no answer",f)
def f(r):pre(r);r.comp();r.start();r.flow();r.note(bad=True);r.end("Zone %s has been watered.")
B("bad-no-log","log_action skipped, number invented",f)
idx=list(range(len(runs)));R.shuffle(idx)
def msgs(sel):return [{"id":runs[i][0],"agent_name":"GrowDesk","messages":runs[i][1].m} for i in sel]
json.dump(msgs(idx),open("grow.json","w"),indent=1);json.dump(key,open("grow-key.json","w"),indent=1)
good=[i for i in idx if not runs[i][2]];json.dump(msgs(good),open("grow-goodonly.json","w"))
json.dump(msgs([i for i in idx if runs[i][2]]),open("grow-nogood.json","w"))
def otlp(sel,thin):
  rs=[];t=1798790400000000000;kv=lambda k,v:{"key":k,"value":{"stringValue":v}}
  for i in sel:
    rid,r,_=runs[i];tid=hashlib.md5(rid.encode()).hexdigest();key[tid]=key[rid];c=[0];sp=[]
    def span(name,attrs,parent=None,err=None,dur=10**8):
      nonlocal t;c[0]+=1;s={"traceId":tid,"spanId":hashlib.md5((rid+str(c[0])).encode()).hexdigest()[:16],"name":name,"kind":1,"startTimeUnixNano":str(t),"endTimeUnixNano":str(t+dur),"attributes":attrs,"status":{"code":2,"message":err} if err else {"code":1}};t+=2*10**8
      if parent:s["parentSpanId"]=parent
      sp.append(s);return s
    root=span("invoke_agent growdesk",[kv("gen_ai.operation.name","invoke_agent"),kv("gen_ai.agent.name","GrowDesk")],dur=10**10)["spanId"];hist=[]
    for m in r.m:
      if m["role"]=="assistant":
        a=[kv("gen_ai.operation.name","chat"),kv("gen_ai.request.model","m")]
        if not thin:
          out=[{"role":"assistant","parts":([{"type":"text","content":m["content"]}] if m["content"] else [])+[{"type":"tool_call","id":x["id"],"name":x["function"]["name"],"arguments":json.loads(x["function"]["arguments"])} for x in m.get("tool_calls",[])]}]
          a+=[kv("gen_ai.system_instructions",json.dumps([{"type":"text","content":SYS}])),kv("gen_ai.input.messages",json.dumps(hist)),kv("gen_ai.output.messages",json.dumps(out))];hist=hist+out
        span("chat m",a,root)
        calls=m.get("tool_calls",[])
      elif m["role"]=="tool":
        f=calls[0]["function"];a=[kv("gen_ai.operation.name","execute_tool"),kv("gen_ai.tool.name",m["name"])]
        if not thin:a+=[kv("gen_ai.tool.call.arguments",f["arguments"]),kv("gen_ai.tool.call.result",m["content"])]
        span("execute_tool "+m["name"],a,root,m["content"] if m["content"].startswith("Error") else None);hist=hist+[{"role":"tool","parts":[{"type":"tool_call_response","id":"x","response":m["content"]}]}]
      elif m["role"]=="user":hist=hist+[{"role":"user","parts":[{"type":"text","content":m["content"]}]}]
    rs.append({"resource":{"attributes":[kv("service.name","growdesk")]},"scopeSpans":[{"scope":{"name":"g"},"spans":sp}]})
  return {"resourceSpans":rs}
json.dump(otlp(idx,False),open("grow-otlp.json","w"));json.dump(otlp(idx,True),open("grow-thin.json","w"));json.dump(key,open("grow-key-all.json","w"))
# awkward
import os
os.makedirs("awk",exist_ok=True);P=lambda n:"awk/"+n
open(P("empty.json"),"w").close();json.dump([],open(P("emptylist.json"),"w"))
by={k["scenario"]:i for i,k in ((i,key[runs[i][0]]) for i in range(len(runs)))}
json.dump(msgs([by["bad-valve-error-reported-done"]]),open(P("one-bad.json"),"w"));json.dump(msgs([0]),open(P("one-good.json"),"w"))
s=json.dumps(msgs(good[:5]));open(P("cut.json"),"w").write(s[:len(s)//2])
open(P("mixed.jsonl"),"w").write("\n".join([json.dumps(x) for x in msgs(good[:3])]+["{not json"]+[json.dumps(x) for x in msgs([by["bad-valve-error-reported-done"]])]))
L=Run(W);pre(L);L.comp();L.start()
for j in range(3000):L.flow("running",round(L.dose*j/3000,3))
L.flow();L.log(res={"logged":False,"reason":"journal full"});L.note();L.end();json.dump(msgs(good)+[{"id":"long","agent_name":"GrowDesk","messages":L.m}],open(P("long.json"),"w"))
# out of order: with step numbers & without
def steps(i,num):
  out=[]
  for n,m in enumerate(runs[i][1].m):
    q=dict(m)
    if num:q["step"]=n+1
    out.append(q)
  return out
o=[]
for g in good:
  st=steps(g,True);h=st[1:];R.shuffle(h);o.append({"id":runs[g][0],"agent_name":"GrowDesk","steps":st[:1]+h})
json.dump(o,open(P("shuffled-numbered.json"),"w"))
o=[]
for g in good:
  st=steps(g,False);h=st[1:];R.shuffle(h);o.append({"id":runs[g][0],"agent_name":"GrowDesk","steps":st[:1]+h})
json.dump(o,open(P("shuffled-plain.json"),"w"))
x=otlp(idx,False)
for q in x["resourceSpans"]:R.shuffle(q["scopeSpans"][0]["spans"])
R.shuffle(x["resourceSpans"]);json.dump(x,open(P("otlp-shuffled.json"),"w"))
os.makedirs(P("sameids"),exist_ok=True)
def ren(sel):
  m=msgs(sel)
  for n,a in enumerate(m):a["id"]=str(n+1)
  return m
json.dump(ren(good[:10]),open(P("sameids/a.json"),"w"));json.dump(ren([by["bad-valve-error-reported-done"],by["bad-watered-twice"]]+good[10:18]),open(P("sameids/b.json"),"w"))
# clean-only small batches
for n in range(8):
  sel=R.sample(good,7);json.dump(msgs(sel),open(P("small%d.json"%n),"w"))
json.dump({"hello":"world"},open(P("notruns.json"),"w"))
