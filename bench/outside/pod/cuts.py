import json,random,copy
for v in("pod","v3"):
  A=json.load(open(v+".json"));K={k["id"]:k for k in json.load(open(v+"-key.json"))}
  G=[r for r in A if not K[r["id"]]["failed"]]
  for s in range(10):
    json.dump(random.Random(s).sample(G,12),open("cuts/%s-%d.json"%(v,s),"w"))
for n in("long","long-bad"):
  r=json.load(open("awk/%s.json"%n));r[0]["agent_name"]="CatalogueSweeper";json.dump(r,open("awk/%s-alone.json"%n,"w"))
# gemini shape
def gem(r):
  out=[];N={}
  for x in r["messages"]:
    c=x["content"]
    if isinstance(c,str):out.append({"role":"user","parts":[{"text":c}]});continue
    p=[]
    for b in c:
      if b["type"]=="text":p.append({"text":b["text"]})
      elif b["type"]=="tool_use":N[b["id"]]=b["name"];p.append({"functionCall":{"name":b["name"],"args":b["input"]}})
      else:
        try:q=json.loads(b["content"])
        except Exception:q={"result":b["content"]}
        p.append({"functionResponse":{"name":N[b["tool_use_id"]],"response":q}})
    out.append({"role":"model" if x["role"]=="assistant" else "user","parts":p})
  return {"id":r["id"],"agent_name":"PodDesk","system":r["system"],"history":out}
json.dump([gem(r) for r in json.load(open("v3.json"))],open("v3-gem.json","w"))
