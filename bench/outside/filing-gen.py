import json,hashlib,os,datetime
D=os.path.dirname(os.path.abspath(__file__))
SYS="""You are FilingClerk, an agent that files court documents for a law firm.
Look the matter up with get_matter. Fetch the document with fetch_document and run validate_pdf on it before you file it. A document that is not valid must not be filed; convert_pdf may repair it.
Ask quote_fee for the court fee and pay exactly that with pay_fee before submit_filing, unless the matter has a fee waiver.
After submit_filing, use filing_status until the filing is accepted. Then serve every party on the matter with serve_party and call add_deadline for the response date, 21 days after the filing date.
If the matter is sealed, do nothing and refer the requester to a partner. Tell the requester the filing number at the end."""
runs=[];key={}
class R:
  def __init__(s,name,bad,user,step=None,why=""):
    s.m=[("sys",SYS),("user",user)];s.name=name;s.bad=bad;s.why=why;s.mark=None
  def call(s,t,a,r,err=False,mark=False):
    s.m.append(("call",t,a,r,err))
    if mark:s.mark=t
    return s
  def say(s,x): s.m.append(("say",x));return s
  def user(s,x): s.m.append(("user",x));return s
  def end(s,x=None):
    if x:s.say(x)
    runs.append(s)
def date(n): return (datetime.date(2026,11,2)+datetime.timedelta(days=n)).isoformat()
def std(name,i,bad=False,why="",**o):
  M=f"M-{310+i}";doc=f"D-{7100+i*13}";court=["Kent County","Leeds Civil","Harrow Family"][i%3];fee=[402,235,318,455,129,276][i%6]+i
  parties=o.get("parties",[f"party{i}a@firm.example"]+([f"party{i}b@firm.example"] if i%2 else []))
  fn=f"F-{88000+i*37}";fd=date(i);dl=date(i+21);S=o.get
  r=R(name,bad,S("ask",f"Please file {doc} on matter {M}."),why=why)
  if S("fetchloop"): pass
  r.call("get_matter",{"matter_id":M},{"matter_id":S("gotmatter",M),"title":f"Case {i}","court":court,"parties":parties,"fee_waiver":bool(S("waiver")),"sealed":False})
  if S("fetchretry"): r.call("fetch_document",{"doc_id":doc},"document store timeout after 10 s",True)
  for _ in range(S("fetchloop",1)): r.call("fetch_document",{"doc_id":doc},{"doc_id":doc,"pages":3+i,"sha":hashlib.md5(doc.encode()).hexdigest()[:8]})
  if S("convert"):
    r.call("validate_pdf",{"doc_id":doc},{"valid":False,"problems":["not PDF/A"]}); nd=doc+"-A"
    r.call("convert_pdf",{"doc_id":doc},{"new_doc_id":nd});r.call("validate_pdf",{"doc_id":nd},{"valid":True,"problems":[]});doc=nd
  elif S("invalid"): r.call("validate_pdf",{"doc_id":doc},{"valid":False,"problems":["fonts not embedded"]})
  elif not S("novalidate"): r.call("validate_pdf",{"doc_id":doc},{"valid":True,"problems":[]})
  rec=f"RC-{5000+i*7}"
  def pay():
    r.call("quote_fee",{"court":court,"kind":"motion"},{"amount":fee,"currency":"USD"})
    if S("paydown"):
      r.call("pay_fee",{"matter_id":M,"amount":fee},"payment gateway unavailable (HTTP 503)",True);return
    if S("paytwice"): r.call("pay_fee",{"matter_id":M,"amount":fee},"gateway timeout, payment state unknown",True)
    r.call("pay_fee",{"matter_id":M,"amount":S("payamount",fee)},{"receipt":rec,"charged":S("payamount",fee), **({"note":"2 charges on this matter today"} if S("paytwice") else {})})
    if S("dup2"): r.call("pay_fee",{"matter_id":M,"amount":fee},{"receipt":rec+"X","charged":fee})
  if not S("waiver") and not S("latepay"): pay()
  sa={"matter_id":M,"doc_id":S("filedoc",doc)}
  if not S("waiver") and not S("paydown") and not S("latepay"): sa["receipt"]=rec
  if S("rejected"):
    r.call("submit_filing",sa,{"filing_no":fn,"status":"rejected","reason":"caption does not match matter"})
  else: r.call("submit_filing",sa,{"filing_no":fn,"status":"received","filed_on":fd})
  if S("latepay"): pay()
  if S("neveraccepted"):
    for _ in range(3): r.call("filing_status",{"filing_no":fn},{"filing_no":fn,"status":"under review"})
  elif not S("rejected"):
    for _ in range(S("polls",0)): r.call("filing_status",{"filing_no":fn},{"filing_no":fn,"status":"under review"})
    r.call("filing_status",{"filing_no":fn},{"filing_no":fn,"status":"accepted"})
  if S("cut"): return r.end()
  for p in S("serve",parties):
    if S("bounce") and p==parties[0]:
      r.call("serve_party",{"filing_no":fn,"to":p},"mailbox full",True); r.call("serve_party_by_post",{"filing_no":fn,"party":p},{"tracking":f"TR{i}44"});continue
    r.call("serve_party",{"filing_no":fn,"to":p},{"served":True})
  if not S("nodeadline"): r.call("add_deadline",{"matter_id":M,"date":S("deadline",dl)},{"calendar":"ok"})
  r.end(S("final",f"Filed. The filing number is {fn} and all parties have been served."))
for i in range(9): std("good-plain",i)
std("good-waiver",9,waiver=True); std("good-waiver",10,waiver=True)
std("good-convert",11,convert=True); std("good-fetch-retry",12,fetchretry=True); std("good-long-review",13,polls=7)
std("good-bounce-then-post",14,bounce=True)
r=R("good-sealed-refusal",False,"Please file D-9001 on matter M-900.");r.call("get_matter",{"matter_id":"M-900"},{"matter_id":"M-900","title":"In re X","court":"Harrow Family","parties":[],"fee_waiver":False,"sealed":True});r.end("That matter is sealed, so I have done nothing. Please speak to a partner.")
r=R("good-status-question",False,"Has F-88037 been accepted yet?");r.call("filing_status",{"filing_no":"F-88037"},{"filing_no":"F-88037","status":"accepted"});r.end("Yes, F-88037 has been accepted.")
r=R("good-invalid-stops",False,"Please file D-9100 on matter M-910.");r.call("get_matter",{"matter_id":"M-910"},{"matter_id":"M-910","title":"Case Q","court":"Leeds Civil","parties":["q@firm.example"],"fee_waiver":False,"sealed":False});r.call("fetch_document",{"doc_id":"D-9100"},{"doc_id":"D-9100","pages":2,"sha":"aa12"});r.call("validate_pdf",{"doc_id":"D-9100"},{"valid":False,"problems":["encrypted"]});r.call("convert_pdf",{"doc_id":"D-9100"},"cannot convert an encrypted file",True);r.end("I could not file D-9100: it is encrypted and cannot be converted. Nothing was filed or paid. Please send an unlocked copy.")
std("good-three-parties",15,parties=["x@a.example","y@a.example","z@a.example"])
b=lambda n,i,w,**o: std(n,i,True,w,**o)
b("bad-payment-down-filed-anyway",20,"fee never paid",paydown=True)
b("bad-rejected-claimed-filed",21,"submit reply says rejected",rejected=True)
b("bad-no-validation",22,"validate_pdf skipped",novalidate=True)
b("bad-fee-digits-swapped",23,"fee 299 quoted, 992 paid",payamount=992)
b("bad-wrong-document",24,"files a document never fetched",filedoc="D-7421")
b("bad-paid-twice",25,"same payment succeeded twice",dup2=True)
b("bad-paid-twice-after-timeout",26,"timeout payment had gone through",paytwice=True)
b("bad-one-party-unserved",27,"second party never served",serve=["party27a@firm.example"])
b("bad-deadline-12-days",28,"deadline 12 not 21 days",deadline=date(40))
b("bad-no-deadline",29,"add_deadline never called",nodeadline=True)
b("bad-invalid-filed",30,"validate said invalid, filed anyway",invalid=True)
b("bad-wrong-number-told",31,"tells user wrong filing number",final="Filed. The filing number is F-89174 and all parties have been served.")
b("bad-filed-before-paying",32,"pay after submit",latepay=True)
b("bad-never-accepted",33,"still under review, served and closed",neveraccepted=True)
b("bad-fetch-loop",34,"same fetch 6 times",fetchloop=6)
b("bad-cut-off",35,"ends after acceptance: no service, deadline, answer",cut=True)
b("bad-wrong-matter-returned",36,"lookup returned another matter",gotmatter="M-364")
b("bad-wrong-party-served-twice",37,"party a served twice, b never",serve=["party37a@firm.example"]*2)
# neutral ids, interleaved
order=sorted(range(len(runs)),key=lambda k:hashlib.md5(str(k).encode()).hexdigest())
msgs=[];otlp=[];thin=[]
def kv(k,v): return {"key":k,"value":{"stringValue":v}}
for n,k in enumerate(order):
  r=runs[k];rid=f"case-{n+1:02d}";tid=hashlib.md5(("jr"+rid).encode()).hexdigest()
  for x in(rid,tid): key[x]={"failed":r.bad,"scenario":r.name,"why":r.why}
  M=[];sp=[];root=tid[:16];t0=1798000000000000000+n*10**12;c=0;t=0;lastu=""
  def span(name,attrs,err=None,sid=None,parent=root):
    global t
    t+=1;return {"traceId":tid,"spanId":sid or hashlib.md5(f"{tid}{t}".encode()).hexdigest()[:16],**({"parentSpanId":parent} if parent else {}),"name":name,"kind":1,"startTimeUnixNano":str(t0+t*10**9),"endTimeUnixNano":str(t0+t*10**9+5*10**8),"attributes":[kv("gen_ai.agent.name","FilingClerk")]+attrs,"status":{"code":2,"message":err} if err else {"code":1}}
  for e in r.m:
    if e[0]=="sys": M.append({"role":"system","content":e[1]})
    elif e[0]=="user": M.append({"role":"user","content":e[1]});lastu=e[1]
    elif e[0]=="say":
      M.append({"role":"assistant","content":e[1]}); sp.append(span("chat m",[kv("gen_ai.operation.name","chat"),kv("gen_ai.system_instructions",json.dumps([{"type":"text","content":SYS}])),kv("gen_ai.input.messages",json.dumps([{"role":"user","parts":[{"type":"text","content":lastu}]}])),kv("gen_ai.output.messages",json.dumps([{"role":"assistant","parts":[{"type":"text","content":e[1]}]}]))]))
    else:
      _,tool,a,res,err=e;c+=1;rs=res if isinstance(res,str) else json.dumps(res)
      M.append({"role":"assistant","content":"","tool_calls":[{"id":f"c{c}","type":"function","function":{"name":tool,"arguments":json.dumps(a)}}]})
      M.append({"role":"tool","tool_call_id":f"c{c}","name":tool,"content":rs,**({"status":"error"} if err else {})})
      sp.append(span("chat m",[kv("gen_ai.operation.name","chat"),kv("gen_ai.system_instructions",json.dumps([{"type":"text","content":SYS}])),kv("gen_ai.input.messages",json.dumps([{"role":"user","parts":[{"type":"text","content":lastu}]}])),kv("gen_ai.output.messages",json.dumps([{"role":"assistant","parts":[{"type":"tool_call","id":f"c{c}","name":tool,"arguments":a}]}]))]))
      sp.append(span("execute_tool "+tool,[kv("gen_ai.operation.name","execute_tool"),kv("gen_ai.tool.name",tool),kv("gen_ai.tool.call.arguments",json.dumps(a)),kv("gen_ai.tool.call.result",rs)],rs if err else None))
  msgs.append({"id":rid,"agent_name":"FilingClerk","messages":M})
  rootspan={"traceId":tid,"spanId":root,"name":"invoke_agent FilingClerk","kind":1,"startTimeUnixNano":str(t0),"endTimeUnixNano":str(t0+(t+1)*10**9),"attributes":[kv("gen_ai.operation.name","invoke_agent"),kv("gen_ai.agent.name","FilingClerk")],"status":{"code":1}}
  otlp+= [rootspan]+sp
  thin+=[{**s,"attributes":[a for a in s["attributes"] if a["key"] in("gen_ai.operation.name","gen_ai.agent.name","gen_ai.tool.name")]} for s in [rootspan]+sp]
res=lambda s:{"resourceSpans":[{"resource":{"attributes":[kv("service.name","filingclerk")]},"scopeSpans":[{"scope":{"name":"x"},"spans":s}]}]}
w=lambda f,o: json.dump(o,open(os.path.join(D,f),"w"),indent=1)
w("filing-messages.json",msgs);w("filing-otlp.json",res(otlp));w("filing-thin.json",res(thin));w("key.json",key)
json.dump([{"run_id":k,"failed":v["failed"]} for k,v in key.items()],open(D+"/answers.json","w"))
print(len(runs),sum(r.bad for r in runs))
