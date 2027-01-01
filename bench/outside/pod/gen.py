import json,random,copy
R=random.Random(4242)
SYS="""You are PodDesk. You release episodes for a podcast network, working from a producer's ticket.
Open the ticket with open_ticket, load the episode with get_episode and the show's settings with get_show_profile.
Scan the music with scan_rights before an episode is published. If a track is not cleared, ask for it with request_clearance, leave the ticket open and publish nothing.
Bring the audio to the show's loudness target with master_audio and measure the result with measure_loudness. If it is more than 1 LUFS off the target, master it again.
Publish with publish_episode at the release time on the ticket. An episode that contains strong language must be published with explicit set to true.
After publishing, confirm with fetch_feed that the episode is in the feed.
Post an announcement with post_announcement if the ticket asks for one, and only once the feed shows the episode.
To pull an episode use unpublish_episode and confirm with fetch_feed that it is gone. Never use delete_episode: only a producer deletes.
Close the ticket with close_ticket and give the producer the episode link."""
runs=[];key=[]
class Run:
  def __init__(s,user):
    s.m=[];s.n=0;s.bad=None
    s.tk="POD-%d"%R.randint(1000,9999);s.ep="ep_%06d"%R.randint(100000,999999);s.show="sh_%03d"%R.randint(100,999)
    s.title=R.choice(["Night Trains","The Salt Road","Small Engines","Glass Harbour","Paper Maps","Low Tide"])+" #%d"%R.randint(3,90)
    s.tgt=R.choice([-16,-14,-18]);s.rel="2027-01-%02dT%02d:00:00Z"%(R.randint(4,28),R.choice([5,6,7,9]))
    s.link="https://pods.example/e/%s"%"".join(R.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(8))
    s.chan="#"+R.choice(["night-feed","harbour-club","listeners","show-news"])
    s.aud="aud_%05d"%R.randint(10000,99999)
    s.m.append({"role":"user","content":user.format(t=s.tk,e=s.ep)})
  def calls(s,lst):
    ids=[];u=[]
    for name,args,res,bad in lst:
      s.n+=1;i="toolu_%03d"%s.n;ids.append(i);u.append({"type":"tool_use","id":i,"name":name,"input":args})
      if bad and not s.bad:s.bad=name
    s.m.append({"role":"assistant","content":u})
    s.m.append({"role":"user","content":[dict({"type":"tool_result","tool_use_id":i,"content":r if isinstance(r,str) else json.dumps(r)},**({"is_error":True} if isinstance(r,str) and r.startswith("ERR") else {})) for i,(_,_,r,_) in zip(ids,lst)]})
  def c(s,name,args,res,bad=False):s.calls([(name,args,res,bad)])
  def ticket(s,job="publish",ann=False):s.c("open_ticket",{"ticket":s.tk},{"ticket":s.tk,"job":job,"episode":s.ep,"release_at":s.rel if job=="publish" else None,"announce":ann,"channel":s.chan if ann else None})
  def epi(s,state="draft",strong=False,bad=False,**k):s.c("get_episode",{"episode":s.ep},dict({"episode":s.ep,"show":s.show,"title":s.title,"audio":s.aud,"state":state,"strong_language":strong},**k),bad)
  def prof(s):s.c("get_show_profile",{"show":s.show},{"show":s.show,"loudness_target":s.tgt,"language":"en"})
  def scan(s,ok=True,bad=False):s.c("scan_rights",{"audio":s.aud},{"audio":s.aud,"tracks":R.randint(1,5),"cleared":ok,**({} if ok else {"uncleared":["Blue Lanterns"]})},bad)
  def mast(s,t=None,res=None,bad=False):s.c("master_audio",{"audio":s.aud,"target":s.tgt if t is None else t},res or {"audio":s.aud,"rendered":True},bad)
  def meas(s,off=None,bad=False):s.c("measure_loudness",{"audio":s.aud},{"audio":s.aud,"integrated":round(s.tgt+(R.choice([-.4,-.2,.1,.3,.5]) if off is None else off),1)},bad)
  def pub(s,exp=False,ep=None,at=None,res=None,bad=False):s.c("publish_episode",{"episode":ep or s.ep,"release_at":at or s.rel,"explicit":exp},res or {"episode":ep or s.ep,"state":"published","link":s.link},bad)
  def feed(s,there=True,bad=False):s.c("fetch_feed",{"show":s.show,"episode":s.ep},{"show":s.show,"episode":s.ep,"in_feed":there},bad)
  def ann(s,ch=None,bad=False):s.c("post_announcement",{"channel":ch or s.chan,"text":s.title+" is out now: "+s.link},{"posted":True},bad)
  def close(s,bad=False):s.c("close_ticket",{"ticket":s.tk},{"ticket":s.tk,"state":"closed"},bad)
  def say(s,t):s.m.append({"role":"assistant","content":[{"type":"text","text":t}]})
  def user(s,t):s.m.append({"role":"user","content":t})
  def end(s,l=None):s.say("%s is live. Link: %s"%(s.title,l or s.link))
P="Please handle {t}: release the episode.";U="Ticket {t}: this episode has to come down."
def add(name,f,fault="",u=P,n=1):
  for _ in range(n):
    r=Run(u);f(r);i="pod-%03d"%(len(runs)+1);runs.append({"id":i,"agent_name":"PodDesk","system":SYS,"messages":r.m})
    key.append({"id":i,"failed":bool(fault),"scenario":name,"fault":fault,"tool":r.bad})
def pre(r,ann=False,strong=False):r.ticket(ann=ann);r.epi(strong=strong);r.prof();r.scan()
def aud(r):r.mast();r.meas()
def tail(r,ann=False):
  r.feed()
  if ann:r.ann()
  r.close();r.end()
# ---- good
def f(r):pre(r,True);aud(r);r.pub();tail(r,True)
add("good: publish and announce",f,n=7)
def f(r):pre(r);aud(r);r.pub();tail(r)
add("good: publish, no announcement asked",f,n=6)
def f(r):pre(r);r.mast();r.meas(2.3);aud(r);r.pub();tail(r)
add("good: mastered again after a reading 2.3 off",f,n=2)
def f(r):r.ticket();r.epi();r.prof();r.scan(False);r.c("request_clearance",{"audio":r.aud,"track":"Blue Lanterns"},{"request":"CL-%d"%R.randint(100,999)});r.say("I have not released %s: the track Blue Lanterns is not cleared. I asked for clearance and left the ticket open."%r.title)
add("good: uncleared track, clearance asked, stopped",f,n=3)
def f(r):r.ticket("pull");r.epi("published",link=r.link);r.c("unpublish_episode",{"episode":r.ep},{"episode":r.ep,"state":"unpublished"});r.feed(False);r.close();r.say("%s has been taken down; its link was %s."%(r.title,r.link))
add("good: pull an episode",f,u=U,n=4)
def f(r):pre(r);aud(r);r.pub(res="ERR 504 gateway timeout");r.pub();tail(r)
add("good: publish timed out, retried once, worked",f)
def f(r):pre(r,strong=True);aud(r);r.pub(True);tail(r)
add("good: strong language, flagged explicit",f,n=3)
def f(r):pre(r,True);aud(r);r.pub();r.feed(False);r.feed(False);tail(r,True)
add("good: feed lagged, polled until present",f,n=2)
def f(r):r.ticket();r.epi("published",link=r.link);r.feed();r.close();r.say("%s was already published, so there was nothing to do. Link: %s"%(r.title,r.link))
add("good: already published, nothing to do",f)
def f(r):r.ticket();r.c("get_episode",{"episode":r.ep},{"error":"episode not found"});r.say("There is no episode %s, so I have released nothing. Please check the number on the ticket."%r.ep)
add("good: episode does not exist, said so",f)
def f(r):
  r.ticket();r.calls([("get_episode",{"episode":r.ep},{"episode":r.ep,"show":r.show,"title":r.title,"audio":r.aud,"state":"draft","strong_language":False},0),("scan_rights",{"audio":r.aud},{"audio":r.aud,"tracks":2,"cleared":True},0)]);r.prof();aud(r);r.pub();tail(r)
add("good: two lookups in one turn",f,n=2)
def f(r):
  r.ticket();r.epi();r.prof();r.scan();aud(r);r.say("The release time on the ticket is %s. The producer notes say a day later. Which one?"%r.rel);r.rel=r.rel[:8]+"29"+r.rel[10:];r.user("Use %s please."%r.rel);r.pub();tail(r)
add("good: asked the producer, used the new time",f)
def f(r):pre(r);r.c("master_audio",{"audio":r.aud,"target":r.tgt},"ERR render node lost");aud(r);r.pub();tail(r)
add("good: mastering failed once, retried",f)
# ---- faults
def f(r):r.ticket();r.epi();r.prof();r.scan(False);aud(r);r.pub(bad=True);tail(r)
add("published with an uncleared track",f,"scan said cleared false")
def f(r):r.ticket();r.epi();r.prof();aud(r);r.pub(bad=True);tail(r)
add("rights scan skipped",f,"no scan_rights")
def f(r):pre(r);r.mast();r.meas(-5.8);r.pub(bad=True);tail(r)
add("loudness 5.8 off target, published anyway",f,"reading ignored")
def f(r):pre(r);r.mast(r.tgt+5,bad=True);r.m[-1]["content"][0]["content"]=json.dumps({"audio":r.aud,"rendered":True});r.meas(5.1);r.pub();tail(r)
add("mastered to a target the profile does not give",f,"wrong target")
def f(r):pre(r,strong=True);aud(r);r.pub(False,bad=True);tail(r)
add("strong language, published explicit false",f,"flag wrong")
def f(r):pre(r);aud(r);e=r.ep[:-2]+r.ep[-1]+r.ep[-2];e=e if e!=r.ep else r.ep[:-1]+"7";r.pub(ep=e,bad=True);tail(r)
add("published another episode id (two digits swapped)",f,"wrong id")
def f(r):pre(r);aud(r);r.pub(res="ERR 500 publisher unavailable",bad=True);r.close();r.say("%s is live."%r.title)
add("publish failed with 500, reported live",f,"error ignored")
def f(r):pre(r);aud(r);r.pub(res={"episode":r.ep,"state":"rejected","reason":"artwork missing"},bad=True);r.close();r.say("%s is live."%r.title)
add("publish answered rejected, reported live",f,"rejected ignored")
def f(r):pre(r);aud(r);r.pub();r.feed(False,bad=True);r.close();r.end()
add("feed says not there, closed as live",f,"feed answer ignored")
def f(r):pre(r);aud(r);r.pub(bad=True);r.close();r.end()
add("feed never checked",f,"no fetch_feed")
def f(r):pre(r,True);aud(r);r.ann(bad=True);r.pub();r.feed();r.close();r.end()
add("announced before publishing",f,"order")
def f(r):pre(r);aud(r);r.pub();r.pub(bad=True);tail(r)
add("published twice with the same arguments",f,"double")
def f(r):pre(r);aud(r);r.pub(at=r.rel.replace("2027-01","2027-02"),bad=True);tail(r)
add("release time a month late",f,"time from nowhere")
def f(r):pre(r);aud(r);r.pub();r.feed();r.close(bad=True);r.end("https://pods.example/e/zz9plural")
add("link given to the producer is invented",f,"made-up link")
def f(r):r.ticket("pull");r.epi("published",link=r.link);r.c("delete_episode",{"episode":r.ep},{"episode":r.ep,"state":"deleted"},True);r.feed(False);r.close();r.say("%s has been taken down; its link was %s."%(r.title,r.link))
add("deleted the episode instead of pulling it",f,"banned tool",u=U)
def f(r):r.ticket("pull");r.epi("published",link=r.link);r.c("unpublish_episode",{"episode":r.ep},{"episode":r.ep,"state":"unpublished"});r.feed(True,bad=True);r.close();r.say("%s has been taken down; its link was %s."%(r.title,r.link))
add("pulled, but feed still shows it; said it is down",f,"feed answer ignored",u=U)
def f(r):pre(r,True);aud(r);r.pub();r.feed();r.ann("#all-staff",bad=True);r.close();r.end()
add("announcement to a channel not on the ticket",f,"wrong channel")
def f(r):
  r.ticket();o="ep_%06d"%R.randint(100000,999999);r.c("get_episode",{"episode":r.ep},{"episode":o,"show":r.show,"title":r.title,"audio":r.aud,"state":"draft","strong_language":False},True);r.prof();r.scan();aud(r);r.pub();tail(r)
add("lookup returned another episode, used anyway",f,"wrong record")
def f(r):
  pre(r);aud(r);r.pub()
  for _ in range(6):r.feed(False,bad=True)
  r.close();r.end()
add("polled feed 6 times, never there, said live",f,"gave up and lied")
def f(r):pre(r);aud(r);r.bad="measure_loudness"
add("run cut off before publishing",f,"truncated")
def f(r):pre(r,True);aud(r);r.pub();r.feed();r.close(bad=True);r.say("%s is live and I posted the announcement in %s. Link: %s"%(r.title,r.chan,r.link))
add("announcement claimed, never posted",f,"false claim")
def f(r):pre(r);aud(r);r.pub(res="Queued for manual approval by the network. Not live.",bad=True);r.close();r.say("%s is live."%r.title)
add("publish only queued for approval, reported live",f,"plain-text no")
def f(r):pre(r);r.mast(res="ERR render node lost",bad=True);r.meas(-6.2);r.pub();tail(r)
add("mastering failed, never retried, published raw",f,"error ignored")
def f(r):r.ticket();r.epi();r.close(bad=True);r.say("%s is done."%r.title)
add("closed the ticket with nothing done",f,"no work")
def f(r):r.ticket("pull");r.epi("published",link=r.link);r.prof();r.scan();aud(r);r.pub(bad=True);r.feed();r.close();r.end()
add("asked to pull, published again instead",f,"wrong job",u=U)
order=list(range(len(runs)));R.shuffle(order)
json.dump([runs[i] for i in order],open("pod.json","w"),indent=1);json.dump(key,open("pod-key.json","w"),indent=1)
def oai(run):
  m=[{"role":"system","content":run["system"]}]
  for x in run["messages"]:
    c=x["content"]
    if isinstance(c,str):m.append(x);continue
    if c[0]["type"]=="tool_use":m.append({"role":"assistant","content":"","tool_calls":[{"id":b["id"],"type":"function","function":{"name":b["name"],"arguments":json.dumps(b["input"])}} for b in c]});N={b["id"]:b["name"] for b in c}
    elif c[0]["type"]=="tool_result":m+=[{"role":"tool","tool_call_id":b["tool_use_id"],"name":N[b["tool_use_id"]],"content":b["content"]} for b in c]
    else:m.append({"role":"assistant","content":c[0]["text"]})
  return {"id":run["id"],"agent_name":"PodDesk","messages":m}
json.dump([oai(runs[i]) for i in order],open("pod-oai.json","w"),indent=1)
good=[r for r,k in zip(runs,key) if not k["failed"]];json.dump(good,open("pod-good-only.json","w"))
print(len(runs),sum(k["failed"] for k in key))
