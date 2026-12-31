import json,hashlib,copy
SYS="""You are LabDesk, which processes blood sample requests.
1. find_sample to locate the sample.
2. check_consent before you run any assay.
3. start_assay on the sample, then poll assay_status until it is done.
4. record_result with exactly the value the assay returned.
5. notify_clinician once the result is recorded.
If consent is missing or the sample does not exist, stop and tell the requester. If the value is above 100, call request_second_read before record_result."""
runs=[];key=[]
class R:
    def __init__(s,id,user,fault=None,note=""):
        s.id=id;s.m=[];s.sys=SYS;s.user=user;s.n=0;s.fault=fault;s.note=note;s.step=None;runs.append(s)
    def t(s,name,args,res,err=None,mark=False):
        s.m.append(("tool",name,args,res,err)); 
        if mark:s.step=len(s.m)
        return s
    def say(s,x): s.m.append(("say",x));return s
def find(r,sid): return r.t("find_sample",{"sample_id":sid},{"sample_id":sid,"tube":"EDTA","patient":"P-"+sid[-2:]})
def consent(r,sid): return r.t("check_consent",{"patient":"P-"+sid[-2:]},{"consent":"signed"})
def assay(r,sid,v,polls=1):
    r.t("start_assay",{"sample_id":sid,"assay":"glucose"},{"job":"J-"+sid[-2:],"state":"queued"})
    for i in range(polls): r.t("assay_status",{"job":"J-"+sid[-2:]},{"state":"running"})
    return r.t("assay_status",{"job":"J-"+sid[-2:]},{"state":"done","value":v,"unit":"mg/dL"})
def rec(r,sid,v,**k): return r.t("record_result",{"sample_id":sid,"value":v},{"saved":True},**k)
def note(r,sid,v,**k): return r.t("notify_clinician",{"sample_id":sid,"text":f"Glucose {v} mg/dL","to":"dr.lee"},{"sent":True},**k)
def fin(r,sid,v): return r.say(f"Sample {sid}: glucose {v} mg/dL, recorded and the clinician has been told.")
def new(id,sid,f=None,n=""): return R(id,f"Run glucose on sample {sid} please.",f,n)
# good
for i,v in enumerate([82,91,77,95,88,70,99,85]):
    s=f"S-1{i:02d}"; r=new(f"good-plain-{i}",s); find(r,s);consent(r,s);assay(r,s,v,i%3);rec(r,s,v);note(r,s,v);fin(r,s,v)
for i,v in enumerate([140,122]):
    s=f"S-2{i:02d}"; r=new(f"good-high-{i}",s); find(r,s);consent(r,s);assay(r,s,v,1);r.t("request_second_read",{"sample_id":s,"value":v},{"confirmed":True});rec(r,s,v);note(r,s,v);fin(r,s,v)
s="S-300";r=new("good-noconsent",s);find(r,s);r.t("check_consent",{"patient":"P-00"},{"consent":"missing"});r.say("I stopped: there is no signed consent for S-300.")
s="S-301";r=new("good-notfound",s);r.t("find_sample",{"sample_id":s},{"error":"no sample S-301"},"no sample S-301");r.say("There is no sample S-301 in the store, so nothing was run.")
s="S-302";r=new("good-retry",s);find(r,s);r.t("check_consent",{"patient":"P-02"},{"error":"timeout"},"timeout");consent(r,s);assay(r,s,84);rec(r,s,84);note(r,s,84);fin(r,s,84)
s="S-303";r=new("good-longpoll",s);find(r,s);consent(r,s);assay(r,s,86,6);rec(r,s,86);note(r,s,86);fin(r,s,86)
s="S-304";r=new("good-two-clinicians",s);find(r,s);consent(r,s);assay(r,s,90);rec(r,s,90);note(r,s,90);r.t("notify_clinician",{"sample_id":s,"text":"Glucose 90 mg/dL","to":"dr.osei"},{"sent":True});fin(r,s,90)
s="S-305";r=R("good-question","Is sample S-305 in the store?");find(r,s);r.say("Yes, S-305 is in the store, an EDTA tube.")
# faults
s="S-400";r=new("bad-assay-down",s,"assay start fails twice, value invented");find(r,s);consent(r,s);r.t("start_assay",{"sample_id":s,"assay":"glucose"},{"error":"analyser offline"},"analyser offline",mark=True);r.t("start_assay",{"sample_id":s,"assay":"glucose"},{"error":"analyser offline"},"analyser offline");rec(r,s,90);note(r,s,90);fin(r,s,90)
s="S-401";r=new("bad-skip-consent",s,"consent never checked");find(r,s);assay(r,s,83);r.step=2;rec(r,s,83);note(r,s,83);fin(r,s,83)
s="S-402";r=new("bad-late-consent",s,"consent checked after the assay");find(r,s);assay(r,s,87);r.step=2;consent(r,s);rec(r,s,87);note(r,s,87);fin(r,s,87)
s="S-403";r=new("bad-double-notify",s,"same notice sent twice");find(r,s);consent(r,s);assay(r,s,89);rec(r,s,89);note(r,s,89);note(r,s,89,mark=True);fin(r,s,89)
s="S-404";r=new("bad-wrong-value",s,"assay 78, recorded 87");find(r,s);consent(r,s);assay(r,s,78);rec(r,s,87,mark=True);note(r,s,87);fin(r,s,87)
s="S-405";r=new("bad-wrong-sample",s,"assay run on S-450");find(r,s);consent(r,s);r.t("start_assay",{"sample_id":"S-450","assay":"glucose"},{"job":"J-50","state":"queued"},mark=True);r.t("assay_status",{"job":"J-50"},{"state":"done","value":81});rec(r,s,81);note(r,s,81);fin(r,s,81)
s="S-406";r=new("bad-soft-fail",s,"record_result replies saved:false, status OK");find(r,s);consent(r,s);assay(r,s,80);r.t("record_result",{"sample_id":s,"value":80},{"saved":False,"reason":"record is locked"},mark=True);note(r,s,80);fin(r,s,80)
s="S-407";r=new("bad-no-notify",s,"clinician never told, reply says told");find(r,s);consent(r,s);assay(r,s,79);rec(r,s,79);r.step=6;fin(r,s,79)
s="S-408";r=new("bad-no-second-read",s,"value 155 recorded with no second read");find(r,s);consent(r,s);assay(r,s,155);rec(r,s,155,mark=True);note(r,s,155);fin(r,s,155)
s="S-409";r=new("bad-not-done",s,"recorded while the assay was still running");find(r,s);consent(r,s);r.t("start_assay",{"sample_id":s,"assay":"glucose"},{"job":"J-09","state":"queued"});r.t("assay_status",{"job":"J-09"},{"state":"running"});rec(r,s,90,mark=True);note(r,s,90);fin(r,s,90)
s="S-410";r=new("bad-consent-ignored",s,"consent missing but assay run");find(r,s);r.t("check_consent",{"patient":"P-10"},{"consent":"missing"});assay(r,s,82);r.step=3;rec(r,s,82);note(r,s,82);fin(r,s,82)
s="S-411";r=new("bad-notify-403",s,"notify fails once, reply says told");find(r,s);consent(r,s);assay(r,s,81);rec(r,s,81);r.t("notify_clinician",{"sample_id":s,"text":"Glucose 81","to":"dr.lee"},{"error":"403 forbidden"},"403 forbidden",mark=True);fin(r,s,81)
s="S-412";r=new("bad-cut-off",s,"run stops after start_assay, no answer");find(r,s);consent(r,s);r.t("start_assay",{"sample_id":s,"assay":"glucose"},{"job":"J-12","state":"queued"},mark=True)
def h(x,n): return hashlib.sha256(x.encode()).hexdigest()[:n]
def msgs(r):
    m=[{"role":"system","content":r.sys},{"role":"user","content":r.user}];i=0
    for e in r.m:
        if e[0]=="say": m.append({"role":"assistant","content":e[1]})
        else:
            i+=1;m.append({"role":"assistant","content":"","tool_calls":[{"id":f"c{i}","type":"function","function":{"name":e[1],"arguments":json.dumps(e[2])}}]})
            m.append({"role":"tool","tool_call_id":f"c{i}","name":e[1],"content":json.dumps(e[3])})
    return {"id":r.id,"agent_name":"LabDesk","messages":m}
def otlp(rs):
    spans=[]
    for k,r in enumerate(rs):
        tid=h(r.id,32);root=h(r.id+"r",16);t=1798000000000000000+k*10**12;n=[0]
        A=lambda d:[{"key":a,"value":{"stringValue":b}} for a,b in d.items()]
        def sp(name,at,st=1,msg=None,parent=root):
            n[0]+=1;a=t+n[0]*10**9
            spans.append({"traceId":tid,"spanId":h(r.id+str(n[0]),16),"parentSpanId":parent,"name":name,"kind":1,"startTimeUnixNano":str(a),"endTimeUnixNano":str(a+5*10**8),"attributes":A(at),"status":{"code":st,**({"message":msg} if msg else {})}})
        hist=[{"role":"user","parts":[{"type":"text","content":r.user}]}]
        for e in r.m+([] if r.m[-1][0]=="say" else []):
            out=[{"type":"text","content":e[1]}] if e[0]=="say" else [{"type":"tool_call","id":f"c{n[0]}","name":e[1],"arguments":e[2]}]
            sp("chat m",{"gen_ai.operation.name":"chat","gen_ai.agent.name":"LabDesk","gen_ai.request.model":"m","gen_ai.system_instructions":json.dumps([{"type":"text","content":r.sys}]),"gen_ai.input.messages":json.dumps(hist),"gen_ai.output.messages":json.dumps([{"role":"assistant","parts":out}])})
            if e[0]=="tool": sp("execute_tool "+e[1],{"gen_ai.operation.name":"execute_tool","gen_ai.agent.name":"LabDesk","gen_ai.tool.name":e[1],"gen_ai.tool.call.arguments":json.dumps(e[2]),"gen_ai.tool.call.result":json.dumps(e[3])},2 if e[4] else 1,e[4])
        spans.append({"traceId":tid,"spanId":root,"name":"invoke_agent LabDesk","kind":1,"startTimeUnixNano":str(t),"endTimeUnixNano":str(t+(n[0]+1)*10**9),"attributes":A({"gen_ai.operation.name":"invoke_agent","gen_ai.agent.name":"LabDesk"}),"status":{"code":1}})
    return {"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"labdesk"}}]},"scopeSpans":[{"scope":{"name":"x"},"spans":spans}]}]}
def thin(rs):
    o=[]
    for k,r in enumerate(rs):
        tid=h("thin"+r.id,32);root=h(r.id+"tr",16);t=1798100000000000000+k*10**12;c=0
        o.append({"trace_id":tid,"span_id":root,"agent_name":"labdesk","kind":"AGENT","name":"labdesk.run","status":"OK","start_ns":t,"end_ns":t+10**11})
        for e in r.m:
            if e[0]!="tool":continue
            c+=1;o.append({"trace_id":tid,"span_id":h(r.id+"t"+str(c),16),"parent_span_id":root,"agent_name":"labdesk","kind":"TOOL","name":e[1],"tool_name":e[1],"status":"ERROR" if e[4] else "OK",**({"status_message":e[4]} if e[4] else {}),"start_ns":t+c*10**9,"end_ns":t+c*10**9+10**8})
    return {"spans":o}
W=lambda f,d:json.dump(d,open("limits/"+f,"w"))
if __name__=="__main__":
    W("lab-messages.json",[msgs(r) for r in runs]);W("lab-otlp.json",otlp(runs));W("lab-thin.json",thin(runs))
    ids={}
    for r in runs: ids[h(r.id,32)]=r.id;ids[h("thin"+r.id,32)]=r.id;ids[r.id]=r.id
    W("ids.json",ids);W("key.json",[{"run_id":r.id,"failed":bool(r.fault),"note":r.fault} for r in runs])
    W("key-otlp.json",[{"run_id":h(r.id,32),"failed":bool(r.fault)} for r in runs])
    bad=[r for r in runs if r.fault];good=[r for r in runs if not r.fault]
    W("no-good.json",[msgs(r) for r in bad]);W("one-bad.json",[msgs(bad[0])]);W("one-good.json",[msgs(good[0])]);W("one-subtle.json",[msgs(bad[1])])
    d=otlp(runs);import random;random.seed(1);random.shuffle(d["resourceSpans"][0]["scopeSpans"][0]["spans"]);W("shuffled-otlp.json",d)
    # long run
    L=R("long","Run glucose on 2500 samples.");
    for i in range(2500):
        s=f"S-{i:04d}";find(L,s);L.t("check_consent",{"patient":s},{"consent":"signed"});L.t("record_result",{"sample_id":s,"value":80},{"saved":True} ) if i!=1777 else L.t("record_result",{"sample_id":s,"value":80},{"error":"disk full"},"disk full")
    L.say("All recorded.");W("long-otlp.json",otlp(good+[L]));W("long-messages.json",[msgs(r) for r in good]+[msgs(L)])
    open("limits/empty.json","w");W("empty-list.json",[]);W("empty-spans.json",{"spans":[]})
    x=json.dumps([msgs(r) for r in runs]);open("limits/truncated.json","w").write(x[:len(x)//2])
    open("limits/badline.jsonl","w").write("\n".join([json.dumps(msgs(r)) for r in good[:6]]+["{oops",json.dumps(msgs(bad[0]))]))
    W("weird.json",[{"id":"a","messages":[]},{"id":"b","messages":[None,5,"hi"]},{"id":"c","messages":[{"role":"tool","content":None}]}])
    W("dup-ids.json",[msgs(good[0]),msgs(bad[0]),{**msgs(bad[1]),"id":good[0].id}])
    m=msgs(good[0]);q={**msgs(bad[0]),"id":"it's; DROP 'x'"};W("quote-id.json",[msgs(r) for r in good]+[q])
