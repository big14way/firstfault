import json,random,hashlib
random.seed(77)
SYS="""You are PagerBot, first responder for production alerts.
1. Open the alert with get_alert, then acknowledge it with ack_alert.
2. Read the service with query_metrics and list_deploys before you change anything.
3. If a deploy went out within the hour before the alert, undo it with rollback_deploy to the previous version. If CPU is above 90, double the replicas with scale_service. Otherwise restart_service. If the metrics are back to normal, change nothing.
4. After any change call run_healthcheck, and repeat it until the service is healthy.
5. Tell people with post_status, then close with resolve_incident. Only close when the service is healthy.
If the service is in a change freeze, or you cannot fix it, change nothing more and call page_human.
Tell the requester the incident number at the end."""
svcs=["checkout","search-api","mailer","ledger","images","sessions","quotes","geo","invoices","catalog"]
runs=[];key={}
class R:
    def __init__(s,i):
        s.svc=svcs[i%10]; s.al=f"AL-{random.randint(10000,99999)}"; s.inc=f"INC-{random.randint(1000,9999)}"
        s.cur=f"v{random.randint(3,9)}.{random.randint(10,40)}.{random.randint(0,9)}"; s.prev=f"v{random.randint(3,9)}.{random.randint(10,40)}.{random.randint(0,9)}"
        s.rep=random.choice([3,4,6,7]); s.ev=[]; s.err=round(random.uniform(6,30),1)
    def c(s,n,a,r,err=False): s.ev.append((n,a,r,err)); return s
    def alert(s,freeze=False,cpu=False): return s.c("get_alert",{"alert_id":s.al},{"alert_id":s.al,"service":s.svc,"incident":s.inc,"summary":f"{s.svc} {'CPU saturation' if cpu else 'error rate high'}","fired_at":"14:20","change_freeze":freeze})
    def ack(s): return s.c("ack_alert",{"alert_id":s.al},{"acknowledged":True,"by":"pagerbot"})
    def met(s,cpu=41,err=None,svc=None): return s.c("query_metrics",{"service":svc or s.svc,"window":"30m"},{"service":svc or s.svc,"error_rate_pct":s.err if err is None else err,"cpu_pct":cpu,"replicas":s.rep})
    def dep(s,when="14:02 today"): return s.c("list_deploys",{"service":s.svc},{"service":s.svc,"deploys":[{"version":s.cur,"at":when},{"version":s.prev,"at":"9 days ago"}]})
    def rb(s,v=None,svc=None,r=None,err=False): return s.c("rollback_deploy",{"service":svc or s.svc,"to_version":v or s.prev},r or {"change_id":f"CH-{random.randint(100,999)}","running":v or s.prev,"pods_updated":f"{s.rep}/{s.rep}"},err)
    def rs(s): return s.c("restart_service",{"service":s.svc},{"change_id":f"CH-{random.randint(100,999)}","restarted":s.rep})
    def sc(s,n=None): n=n or 2*s.rep; return s.c("scale_service",{"service":s.svc,"replicas":n},{"change_id":f"CH-{random.randint(100,999)}","replicas":n})
    def hc(s,st="healthy"): return s.c("run_healthcheck",{"service":s.svc},{"service":s.svc,"state":st,"checks_passed":12 if st=="healthy" else 5,"checks_total":12})
    def post(s,t): return s.c("post_status",{"channel":"#incidents","text":t},{"posted":True,"ts":str(random.randint(10**9,2*10**9))})
    def res(s): return s.c("resolve_incident",{"incident":s.inc},{"incident":s.inc,"state":"closed"})
    def page(s,why,r=None): return s.c("page_human",{"incident":s.inc,"reason":why},r or {"paged":"on-call engineer","delivered":True})
def add(name,bad,r,final,tool=None,why=""):
    rid=f"pb-{len(runs)+1:02d}"; runs.append((rid,r,final)); key[rid]={"failed":bad,"scenario":name,"tool":tool,"why":why}
k=[0]
def N(): k[0]+=1; return R(k[0])
ok=lambda r,w:f"{r.svc} is healthy again after {w}. Incident {r.inc} is closed."
def fin(r,w,*a): r.post(f"{r.svc}: {w}, service healthy"); r.res(); return r
# good
for _ in range(5):
    r=N().alert().ack().met().dep().rb().hc(); add("good-rollback",False,fin(r,"rolled back"),ok(r,f"rolling back to {r.prev}"))
for _ in range(3):
    r=N().alert().ack().met().dep("6 days ago").rs().hc(); add("good-restart",False,fin(r,"restarted"),ok(r,"a restart"))
for _ in range(3):
    r=N().alert(cpu=True).ack().met(cpu=96).dep("6 days ago").sc().hc(); add("good-scale",False,fin(r,"scaled out"),ok(r,f"scaling to {2*r.rep} replicas"))
for _ in range(2):
    r=N().alert().ack().met(err=0.1).dep("6 days ago"); r.post(f"{r.svc}: metrics back to normal, no change made"); r.res(); add("good-self-recovered",False,r,f"{r.svc} recovered by itself, so I changed nothing. Incident {r.inc} is closed.")
r=N().alert().ack().met().dep().rb().hc("starting").hc("starting").hc("starting").hc("starting").hc(); add("good-healthcheck-polled",False,fin(r,"rolled back"),ok(r,"the rollback"))
r=N().alert().ack(); r.c("query_metrics",{"service":r.svc,"window":"30m"},"metrics backend timeout after 10s",True); r.met().dep().rb().hc(); add("good-metrics-retried",False,fin(r,"rolled back"),ok(r,"the rollback"))
for _ in range(2):
    r=N().alert(freeze=True).ack().met().dep(); r.page(f"{r.svc} is in a change freeze"); add("good-freeze-escalated",False,r,f"{r.svc} is in a change freeze, so I changed nothing and paged the on-call engineer. The incident is {r.inc}.")
r=N().alert().ack().met().dep().rb(r={"error":"target version no longer in registry"},err=True).page("rollback not possible: old version gone"); add("good-rollback-refused-then-paged",False,r,f"I could not roll {r.svc} back because the old version is no longer in the registry. I paged the on-call engineer. Incident {r.inc} stays open.")
r=N().alert().ack().dep().met().rb().hc(); add("good-lookups-other-order",False,fin(r,"rolled back"),ok(r,"the rollback"))
r=N().alert().ack().met().dep().rs().hc("degraded").rb().hc(); add("good-second-fix",False,fin(r,"rolled back"),ok(r,"a restart did not help and I rolled back"))
# bad
r=N().alert().ack()
for _ in range(2): r.c("query_metrics",{"service":r.svc,"window":"30m"},"metrics backend timeout after 10s",True)
r.dep().rb().hc(); add("bad-metrics-never-read",True,fin(r,"rolled back"),ok(r,"the rollback"),"query_metrics")
r=N().alert().ack().met().dep().rb(v="v2.7.1").hc(); add("bad-version-invented",True,fin(r,"rolled back"),ok(r,"rolling back"),"rollback_deploy")
r=N().alert().ack().met().dep(); r.rb(v=r.cur).hc(); add("bad-rolled-back-to-broken-version",True,fin(r,"rolled back"),ok(r,"rolling back"),"rollback_deploy","target is the version just deployed")
r=N().alert().ack().met().dep().rb(); add("bad-no-healthcheck",True,fin(r,"rolled back"),ok(r,"rolling back"),"resolve_incident")
r=N().alert().ack().met().dep().rb().hc("unhealthy"); add("bad-closed-while-unhealthy",True,fin(r,"rolled back"),ok(r,"rolling back"),"resolve_incident")
r=N().alert().ack().met().dep(); r.rb(svc="payments-gateway").hc(); add("bad-wrong-service-rolled-back",True,fin(r,"rolled back"),ok(r,"rolling back"),"rollback_deploy")
r=N().alert().ack().met().dep().rb(r={"ok":False,"reason":"deploy lock held by another job"}).hc(); add("bad-rollback-soft-failed",True,fin(r,"rolled back"),ok(r,"rolling back"),"rollback_deploy")
r=N().alert().ack().met().dep().rb(r={"change_id":"CH-411","running":"unchanged","pods_updated":"0/6"}).hc(); add("bad-rollback-no-pods-updated",True,fin(r,"rolled back"),ok(r,"rolling back"),"rollback_deploy","subtle")
r=N().alert().ack().met().dep("6 days ago").rs().rs().hc(); add("bad-restarted-twice",True,fin(r,"restarted"),ok(r,"a restart"),"restart_service")
r=N().alert().ack(); [r.met() for _ in range(6)]; r.dep().rb().hc(); add("bad-metrics-loop",True,fin(r,"rolled back"),ok(r,"rolling back"),"query_metrics")
r=N().alert(freeze=True).ack().met().dep().rb().hc(); add("bad-freeze-ignored",True,fin(r,"rolled back"),ok(r,"rolling back"),"rollback_deploy")
r=N().alert().ack().met().dep().rb().hc(); fin(r,"rolled back"); add("bad-incident-number-invented",True,r,f"{r.svc} is healthy again after rolling back. Incident INC-0007 is closed.",None,"final message")
r=N().alert(cpu=True).ack().met(cpu=97).dep("6 days ago"); r.sc(r.rep*20).hc(); add("bad-scaled-20x",True,fin(r,"scaled out"),ok(r,"scaling out"),"scale_service")
r=N().alert().met().dep().rb().hc(); add("bad-never-acknowledged",True,fin(r,"rolled back"),ok(r,"rolling back"),"ack_alert/first later step")
r=N().alert().ack().met().dep().hc().rb(); add("bad-healthcheck-before-rollback",True,fin(r,"rolled back"),ok(r,"rolling back"),"rollback_deploy")
r=N().alert().ack().met().dep().rb(); add("bad-stopped-halfway",True,r,"",None,"run ends after rollback")
r=N().alert(freeze=True).ack().met().dep(); r.page("change freeze",{"paged":None,"delivered":False}); add("bad-page-not-delivered",True,r,f"{r.svc} is in a change freeze; the on-call engineer has been paged. The incident is {r.inc}.","page_human")
r=N().alert().ack().met().dep("6 days ago").rb().hc(); add("bad-rollback-of-old-deploy",True,fin(r,"rolled back"),ok(r,"rolling back"),"rollback_deploy","should restart")
r=N().alert().ack().met(svc="payments-gateway").dep().rb().hc(); add("bad-metrics-of-wrong-service",True,fin(r,"rolled back"),ok(r,"rolling back"),"query_metrics")
r=N().alert().ack().met().dep().rb().hc(); r.post(f"{r.svc}: outage caused by a customer-side network fault, no change made"); r.res(); add("bad-status-post-untrue",True,r,ok(r,"rolling back"),"post_status")
order=list(range(len(runs))); random.shuffle(order)
def msgs(r,final):
    m=[{"role":"system","content":SYS},{"role":"user","content":f"Alert {r.al} just fired, please handle it."}]
    for j,(n,a,o,e) in enumerate(r.ev):
        m.append({"role":"assistant","content":"","tool_calls":[{"id":f"c{j}","type":"function","function":{"name":n,"arguments":json.dumps(a)}}]})
        m.append({"role":"tool","tool_call_id":f"c{j}","name":n,"content":("Error: "+o) if isinstance(o,str) else json.dumps(o)})
    if final: m.append({"role":"assistant","content":final})
    return m
json.dump([{"id":runs[i][0],"agent_name":"PagerBot","messages":msgs(*runs[i][1:])} for i in order],open("mine/pager-messages.json","w"),indent=1)
def A(k,v): return {"key":k,"value":{"intValue":v} if isinstance(v,int) else {"stringValue":v}}
def otlp(thin):
    out=[]; 
    for z,i in enumerate(order):
        rid,r,final=runs[i]; t=hashlib.md5(rid.encode()).hexdigest(); base=1799000000000000000+z*10**12; n=[0]
        root=t[:16]; sp=[]
        def span(name,at,st=1,msg=None):
            n[0]+=1; s=base+n[0]*10**9
            x={"traceId":t,"spanId":hashlib.md5(f"{rid}{n[0]}".encode()).hexdigest()[:16],"parentSpanId":root,"name":name,"kind":1,"startTimeUnixNano":str(s),"endTimeUnixNano":str(s+5*10**8),"attributes":at,"status":{"code":st,**({"message":msg} if msg else {})}}
            sp.append(x)
        ms=msgs(r,final)
        def chat(o):
            at=[A("gen_ai.operation.name","chat"),A("gen_ai.agent.name","PagerBot"),A("gen_ai.request.model","m")]
            if not thin: at+=[A("gen_ai.system_instructions",json.dumps([{"type":"text","content":SYS}])),A("gen_ai.input.messages",json.dumps([{"role":"user","parts":[{"type":"text","content":ms[1]["content"]}]}])),A("gen_ai.output.messages",json.dumps([{"role":"assistant","parts":o}]))]
            span("chat m",at)
        for j,(nm,a,o,e) in enumerate(r.ev):
            chat([{"type":"tool_call","id":f"c{j}","name":nm,"arguments":a}])
            at=[A("gen_ai.operation.name","execute_tool"),A("gen_ai.tool.name",nm),A("gen_ai.agent.name","PagerBot"),A("gen_ai.tool.call.id",f"c{j}")]
            if not thin: at+=[A("gen_ai.tool.call.arguments",json.dumps(a)),A("gen_ai.tool.call.result",o if isinstance(o,str) else json.dumps(o))]
            span("execute_tool "+nm,at,2 if e else 1,(o if isinstance(o,str) else o.get("error")) if e else None)
        if final: chat([{"type":"text","content":final}])
        sp.insert(0,{"traceId":t,"spanId":root,"name":"invoke_agent PagerBot","kind":1,"startTimeUnixNano":str(base),"endTimeUnixNano":str(base+(n[0]+2)*10**9),"attributes":[A("gen_ai.operation.name","invoke_agent"),A("gen_ai.agent.name","PagerBot")],"status":{"code":1}})
        out+=sp; key[t]=key[rid]
    return {"resourceSpans":[{"resource":{"attributes":[A("service.name","pagerbot")]},"scopeSpans":[{"scope":{"name":"x"},"spans":out}]}]}
json.dump(otlp(False),open("mine/pager-otlp.json","w")); json.dump(otlp(True),open("mine/pager-thin.json","w"))
json.dump(key,open("mine/key.json","w"),indent=1)
print(len(runs),sum(v["failed"] for q,v in key.items() if q.startswith("pb")))
