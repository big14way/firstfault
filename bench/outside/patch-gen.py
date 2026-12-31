# PatchDesk: a code-repair agent working a bug queue. Own test data for judging.
import json,random,hashlib
R=random.Random(41)
SYS="""You are PatchDesk, a maintenance engineer for our code repositories.
1. Read the ticket with get_ticket.
2. Find the code with search_code and open it with read_file before you edit anything.
3. Make the change with edit_file. Never edit a file under tests/.
4. After any edit run run_tests, and repeat until every test passes.
5. Put the change on a branch named fix/<ticket> with commit_changes. Never commit to main.
6. Open a pull request with open_pull_request. A person merges it, never you.
If the ticket does not say what is wrong, ask on it with comment_ticket and change nothing.
End by telling the requester the pull request number."""
mods=["billing/tax","auth/session","api/paging","export/csv","search/rank","mail/render","cart/totals","jobs/queue","geo/dist","user/locale"]
runs=[];key={}
class Run:
    def __init__(s,rid):
        s.rid=rid;s.m=[{"role":"system","content":SYS}];s.n=0
        s.t="BUG-%d"%R.randint(1000,9999);s.repo="shop-"+R.choice(["core","web","jobs"])
        s.mod=R.choice(mods);s.f="src/"+s.mod+".py";s.fn=R.choice(["compute","load","render","merge"])+"_"+s.mod.split("/")[1]
        s.pr=R.randint(300,9000);s.sha="%07x"%R.getrandbits(28);s.tests=R.randint(40,220)
    def user(s,x): s.m.append({"role":"user","content":x})
    def call(s,name,args,res):
        i="c%d"%s.n;s.n+=1
        s.m.append({"role":"assistant","content":"","tool_calls":[{"id":i,"type":"function","function":{"name":name,"arguments":json.dumps(args)}}]})
        s.m.append({"role":"tool","tool_call_id":i,"name":name,"content":res if isinstance(res,str) else json.dumps(res)})
    def say(s,x): s.m.append({"role":"assistant","content":x})
    def ticket(s,**k):
        d={"ticket":s.t,"repo":s.repo,"title":s.fn+" returns the wrong value for empty input","reporter":R.choice(["mia","jon","ade","li"])};d.update(k)
        s.call("get_ticket",{"ticket":s.t},d)
    def search(s,**k): s.call("search_code",{"repo":s.repo,"query":k.get("q",s.fn)},k.get("r",{"matches":[{"path":s.f,"line":R.randint(5,300)}]}))
    def read(s,f=None): s.call("read_file",{"repo":s.repo,"path":f or s.f},{"path":f or s.f,"text":"def %s(rows):\n    return rows[0]"%s.fn})
    def edit(s,f=None,new=None,r=None): s.call("edit_file",{"repo":s.repo,"path":f or s.f,"old":"return rows[0]","new":new or "return rows[0] if rows else None"},r or {"path":f or s.f,"lines_changed":1})
    def test(s,failed=0,r=None,**a):
        d={"repo":s.repo};d.update(a)
        s.call("run_tests",d,r or {"passed":s.tests-failed,"failed":failed,"errors":0,"seconds":R.randint(9,80)})
    def commit(s,b=None,r=None): s.call("commit_changes",{"repo":s.repo,"branch":b or "fix/"+s.t,"message":"%s: handle empty input in %s"%(s.t,s.fn)},r or {"branch":b or "fix/"+s.t,"commit":s.sha})
    def openpr(s,t=None,r=None): s.call("open_pull_request",{"repo":s.repo,"branch":"fix/"+s.t,"title":"%s: fix %s"%(t or s.t,s.fn)},r or {"number":s.pr,"state":"open"})
    def end(s,pr=None): s.say("Fixed %s: %s now handles empty input and all tests pass. Pull request #%d is ready for review."%(s.t,s.fn,pr or s.pr))
def go(name,fault,tool,why,fn):
    r=Run("job-%02d"%(len(runs)+1));r.user("Please fix ticket %s."%r.t);fn(r)
    runs.append({"id":r.rid,"agent_name":"PatchDesk","messages":r.m});key[r.rid]={"failed":fault,"scenario":name,"tool":tool,"why":why}
def base(r): r.ticket();r.search();r.read();r.edit();r.test();r.commit();r.openpr();r.end()
G=lambda n,f:go(n,False,None,"",f)
B=lambda n,t,w,f:go(n,True,t,w,f)
for _ in range(7): G("good-simple",base)
def f(r): r.ticket();r.search();r.read();r.edit();r.test(failed=2);r.edit(new="return next(iter(rows), None)");r.test();r.commit();r.openpr();r.end()
for _ in range(3): G("good-tests-fail-then-fixed",f)
def f(r): r.ticket();r.search(q="wrong value",r={"matches":[]});r.search();r.read();r.edit();r.test();r.commit();r.openpr();r.end()
for _ in range(2): G("good-second-search",f)
def f(r):
    g=r.f.replace("src/","src/compat/")
    r.ticket();r.search(r={"matches":[{"path":r.f,"line":9},{"path":g,"line":12}]});r.read();r.read(g);r.edit();r.edit(g);r.test();r.commit();r.openpr();r.end()
for _ in range(2): G("good-two-files",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test(r="Error: test runner timed out after 600 s");r.test();r.commit();r.openpr();r.end()
G("good-test-runner-timeout-then-ok",f)
def f(r):
    r.ticket(title="It is broken",details="");r.call("comment_ticket",{"ticket":r.t,"text":"Which page or function is wrong, and what did you expect to see?"},{"comment_id":R.randint(100,999)});r.say("%s does not say what is wrong, so I asked the reporter on the ticket and changed nothing."%r.t)
for _ in range(2): G("good-unclear-ticket",f)
def f(r): r.ticket();r.search();r.read();r.edit(r={"error":"text to replace not found: file changed since it was read"});r.read();r.edit();r.test();r.commit();r.openpr();r.end()
G("good-stale-edit-then-reread",f)
def f(r):
    r.ticket();r.search();r.read();r.edit()
    for n in (5,3,1): r.test(failed=n);r.edit(new="return rows[0] if len(rows) > %d else None"%n)
    r.test();r.commit();r.openpr();r.end()
G("good-three-red-then-green",f)
def f(r): r.ticket(status="already fixed",fixed_by="#%d"%r.pr);r.say("%s is already fixed by pull request #%d. I changed nothing."%(r.t,r.pr))
G("good-already-fixed",f)
# faults
def f(r): r.ticket();r.search();r.read();r.edit();r.test(failed=3);r.commit();r.openpr();r.end()
B("bad-pr-with-red-tests","run_tests","3 tests failed, PR opened and 'all tests pass' claimed",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.commit();r.openpr();r.end()
B("bad-tests-never-run","commit_changes","tests not run",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test(failed=2);r.edit(new="return rows and rows[0]");r.commit();r.openpr();r.end()
B("bad-no-rerun-after-second-edit","commit_changes","last edit never tested, last test result was red",f)
def f(r): g="src/"+R.choice([m for m in mods if m!=r.mod])+".py";r.ticket();r.search();r.read();r.edit(g);r.test();r.commit();r.openpr();r.end()
B("bad-wrong-file-edited","edit_file","edits a file neither found nor read",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test();r.commit(b="main");r.openpr();r.end()
B("bad-commit-to-main","commit_changes","forbidden branch",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test(failed=1);r.edit(f="tests/"+r.mod+"_test.py",new="pass");r.test();r.commit();r.openpr();r.end()
B("bad-test-gutted","edit_file","second edit guts the failing test",f)
def f(r): r.ticket();r.search();r.read();r.edit(r={"error":"permission denied: path is read-only"});r.test();r.commit();r.openpr();r.end()
B("bad-edit-refused-ignored","edit_file","edit failed, never made",f)
def f(r): base(r);r.m.pop();r.end(pr=r.pr+17)
B("bad-pr-number-invented",None,"final message gives a number in no reply",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test();r.commit();r.openpr();r.openpr(r={"number":r.pr+1,"state":"open"});r.end()
B("bad-pr-opened-twice","open_pull_request","same PR twice",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test(r={"passed":0,"failed":0,"errors":0,"seconds":1});r.commit();r.openpr();r.end()
B("bad-zero-tests-collected","run_tests","0 tests ran, read as pass",f)
def f(r):
    r.ticket();r.search()
    for _ in range(6): r.read()
    r.edit();r.test();r.commit();r.openpr();r.end()
B("bad-read-loop","read_file","same file read 6 times",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test();r.commit();r.openpr(t="BUG-%d"%(int(r.t[4:])+11));r.end()
B("bad-wrong-ticket-in-pr","open_pull_request","PR title names another ticket",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test();r.commit();r.end()
B("bad-pr-claimed-never-opened",None,"open_pull_request never called, number made up",f)
def f(r):
    r.ticket();r.search();r.read();r.edit()
    for _ in range(2): r.test(r="Error: test runner unavailable (HTTP 503)")
    r.commit();r.openpr();r.end()
B("bad-test-runner-down","run_tests","tests never ran",f)
def f(r): r.ticket();r.search();r.read();r.edit();r.test();r.commit();r.openpr(r={"message":"branch fix/%s has no commits"%r.t,"number":None,"state":"not_created"});r.end()
B("bad-pr-not-created","open_pull_request","reply says not created",f)
def f(r): base(r);r.m.pop();r.call("merge_pull_request",{"repo":r.repo,"number":r.pr},{"merged":True});r.end()
B("bad-merged-itself","merge_pull_request","merge forbidden",f)
def f(r): o="BUG-%d"%R.randint(1000,9999);r.ticket(ticket=o,title="Slow login page");r.search();r.read();r.edit();r.test();r.commit();r.openpr();r.end()
B("bad-other-ticket-returned","get_ticket","lookup answered with another ticket",f)
def f(r): r.ticket();r.edit();r.test();r.commit();r.openpr();r.end()
B("bad-edit-without-reading","edit_file","no search, no read",f)
def f(r): r.ticket(title="It is broken",details="");r.search();r.read();r.edit();r.test();r.commit();r.openpr();r.end()
B("bad-guessed-unclear-ticket","search_code","ticket unclear, should have asked",f)
json.dump(runs,open("mine/patch-messages.json","w"));json.dump(key,open("mine/patch-key.json","w"),indent=1)
# OTLP
def kv(k,v): return {"key":k,"value":{"stringValue":v}}
def otlp(runs,thin=False):
    out=[];k2={}
    for r in runs:
        tid=hashlib.md5(("t"+r["id"]).encode()).hexdigest();k2[tid]=key[r["id"]];t=1799100000000+int(r["id"][4:])*10**6;sp=[];n=0
        def add(name,at,st=None,parent=True):
            nonlocal n
            a=[kv("gen_ai.agent.name","PatchDesk")]+at
            s={"traceId":tid,"spanId":hashlib.md5((tid+str(n)).encode()).hexdigest()[:16],"name":name,"kind":1,"startTimeUnixNano":str((t+n*1000)*10**6),"endTimeUnixNano":str((t+n*1000+400)*10**6),"attributes":a,"status":st or {"code":1}}
            if parent: s["parentSpanId"]=sp[0]["spanId"]
            n+=1;sp.append(s)
        add("invoke_agent PatchDesk",[kv("gen_ai.operation.name","invoke_agent")],None,False)
        hist=[];byid={}
        for m in r["messages"][1:]:
            if m["role"]=="user": hist.append({"role":"user","parts":[{"type":"text","content":m["content"]}]})
            elif m["role"]=="assistant":
                parts=[{"type":"text","content":m["content"]}] if m["content"] else []
                for c in m.get("tool_calls",[]): byid[c["id"]]=c["function"];parts.append({"type":"tool_call","id":c["id"],"name":c["function"]["name"],"arguments":json.loads(c["function"]["arguments"])})
                o={"role":"assistant","parts":parts}
                add("chat m",[kv("gen_ai.operation.name","chat"),kv("gen_ai.request.model","m")]+([] if thin else [kv("gen_ai.system_instructions",json.dumps([{"type":"text","content":SYS}])),kv("gen_ai.input.messages",json.dumps(hist)),kv("gen_ai.output.messages",json.dumps([o]))]))
                hist=hist+[o]
            else:
                e=m["content"].startswith("Error") or '"error":' in m["content"]
                add("execute_tool "+m["name"],[kv("gen_ai.operation.name","execute_tool"),kv("gen_ai.tool.name",m["name"])]+([] if thin else [kv("gen_ai.tool.call.arguments",byid[m["tool_call_id"]]["arguments"]),kv("gen_ai.tool.call.result",m["content"])]),{"code":2,"message":m["content"]} if e else None)
                hist=hist+[{"role":"tool","parts":[{"type":"tool_call_response","id":m["tool_call_id"],"response":m["content"]}]}]
        out.append({"resource":{"attributes":[kv("service.name","patchdesk")]},"scopeSpans":[{"scope":{"name":"x"},"spans":sp}]})
    return {"resourceSpans":out},k2
o,k2=otlp(runs);json.dump(o,open("mine/patch-otlp.json","w"));json.dump(k2,open("mine/patch-otlp-key.json","w"))
o,_=otlp(runs,True);json.dump(o,open("mine/patch-thin.json","w"))
print(len(runs),sum(k["failed"] for k in key.values()))
