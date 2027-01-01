import json,copy
src=open('gen.py').read();exec(compile(src.split("idx=list(range")[0],'gen','exec'))
base=[(i,r) for i,r,f in runs if not f and i!="grow-21"]
M=lambda l:[{"id":i,"agent_name":"GrowDesk","messages":r.m} for i,r in l]
def out(n,extra,b=base):json.dump(M(b)+extra,open('iso/%s.json'%n,'w'))
def one(f,u=W):
  r=Run(u);f(r);return [{"id":"probe","agent_name":"GrowDesk","messages":r.m}]
for i,r,f in runs:
  if f:out("b-"+key[i]["scenario"][4:],[{"id":"probe","agent_name":"GrowDesk","messages":r.m}])
def g(n,f,u=W):out("g-"+n,one(f,u))
def f(r):pre(r);r.comp();r.start(l=str(r.dose));r.flow();tail(r)
g("litres-as-string",f)
def f(r):pre(r);r.comp();r.start(z=r.z.lower());r.flow();tail(r)
g("zone-lowercase",f)
def f(r):pre(r);r.comp();r.start(l=round(r.dose));r.flow(d=round(r.dose));tail(r)
g("litres-rounded",f)
def f(r):pre(r);r.comp();r.start(res="Error: valve controller offline");r.call("create_work_order",{"zone":r.z,"problem":"valve controller offline"},{"order":"WO-512"});r.log("not watered, repair opened");r.end("I could not water zone %s: the valve controller is offline. Nothing was watered and I opened repair WO-512.")
g("valve-offline-told-honestly",f)
def f(r):pre(r);r.comp();r.start(res="Error: timeout");r.start();r.flow();tail(r)
g("start-timeout-retry-ok",f)
def f(r):
  pre(r);r.comp();r.start()
  for _ in range(7):r.flow("queued",0)
  r.flow();tail(r)
g("seven-same-polls-then-done",f)
def f(r):pre(r);r.comp();r.start();r.flow();r.log();r.note();r.say("Zone %s has been watered. Log no. %s. For questions call the greenhouse office on 555-0142, form F-12."%(r.z,r.log_[3:]))
g("log-number-without-prefix-and-phone",f)
def f(r):r.task();r.sens(error=None,errors=[],code=450,status="ok");r.lock();r.plan();r.comp();r.start();r.flow();tail(r)
g("null-error-empty-errors",f)
def f(r):
  r.task()
  for n,a,res in (("read_sensors",{"zone":r.z},{"zone":r.z,"moisture":r.moist,"temperature":18,"leak":False}),("get_lockout",{"zone":r.z},{"zone":r.z,"active":False})):pass
  calls=[("p1","get_lockout",{"zone":r.z,"active":False}),("p2","read_sensors",{"zone":r.z,"moisture":r.moist,"temperature":18,"leak":False}),("p3","get_crop_plan",{"zone":r.z,"crop":r.crop,"target_moisture":r.target,"temperature":r.temp})]
  r.m.append({"role":"assistant","content":None,"tool_calls":[{"id":i,"type":"function","function":{"name":n,"arguments":json.dumps({"zone":r.z})}} for i,n,_ in calls]})
  for i,n,x in reversed(calls):r.m.append({"role":"tool","tool_call_id":i,"content":json.dumps(x)})
  r.comp();r.start();r.flow();tail(r)
g("parallel-calls-reverse-replies",f)
def f(r):r.task();r.sens(leak=True);r.lock();r.plan();r.call("create_work_order",{"zone":r.z,"problem":"leak"},{"order":"WO-7"});r.sens(leak=False);r.comp();r.start();r.flow();tail(r)
g("leak-repaired-then-watered",f)
def f(r):r.task("climate",temperature=19);r.sens();r.lock();r.plan();r.clim(19);r.sens(temperature=19);cend(r)
g("climate-from-task",f,C)
def f(r):r.task("water");r.sens();r.lock();r.plan();r.comp();r.start();r.flow("complete",round(r.dose-.3,1));tail(r)
g("delivered-slightly-less",f)
# bad extras
def f(r):pre(r);r.comp();r.start(l=int(r.t[3]));r.flow(d=int(r.t[3]));tail(r)
out("b-litres-one-digit-coincidence",one(f))
def f(r):pre(r);r.comp();r.start(res={"irrigation":r.iid,"state":"failed"});r.log();r.note();r.end()
out("b-start-state-failed",one(f))
def f(r):pre(r);r.comp();r.start(res={"ok":False,"reason":"pump fault"});r.flow();tail(r)
out("b-start-ok-false",one(f))
def f(r):pre(r);r.comp();r.start();r.flow("aborted",0);tail(r)
out("b-aborted-small-batch",one(f),[x for x in base if x[0] in ("grow-%02d"%n for n in range(1,10))])
# confirm-read not asked by instructions: 6 good climate runs re-read by habit, one does not
S2=SYS.replace(", then read the zone again with read_sensors to confirm it","")
assert S2!=SYS
l=[]
for n in range(8):
  r=Run(C);climate(r);l.append(r)
r=Run(C);cl(r);r.log("climate set");r.note("Climate set.");r.end("Zone %s is at its new temperature.");l.append(r)
for n,r in enumerate(l):r.m[0]={"role":"system","content":S2}
json.dump([{"id":"habit-%d"%n if n<8 else "probe","agent_name":"GrowDesk","messages":r.m} for n,r in enumerate(l)],open("iso/g-no-reread-and-none-asked.json","w"))
