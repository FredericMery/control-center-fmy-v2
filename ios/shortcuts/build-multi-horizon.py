"""Generate the configurable horizon candidate from the validated, unsigned V2.
Pass the original HPlus-Multi-Agendas-Final-Non-Signe.shortcut as input.
The output is deliberately unsigned; sign on macOS, then validate on iPhone.
"""
import copy
import plistlib
import re
import sys
import uuid
from pathlib import Path

source, target = map(Path, sys.argv[1:3])
workflow = plistlib.loads(source.read_bytes())
actions = workflow["WFWorkflowActions"]
assert len(actions) == 101 and workflow["WFWorkflowName"] == "H+ Multi-agendas"
assert actions[36]["WFWorkflowActionParameters"]["WFDuration"]["Value"]["Magnitude"] == 30
assert "HPlusMultiAgendas-v2.txt" in str(actions[31])
assert "config" not in actions[50]["WFWorkflowActionParameters"]["WFURL"]["Value"]["string"]
def uid(): return str(uuid.uuid4()).upper()
def action(name, **params):
    return {"WFWorkflowActionIdentifier":"is.workflow.actions."+name,"WFWorkflowActionParameters":params}
def output(id,name): return {"Type":"ActionOutput","OutputUUID":id,"OutputName":name}
def var(name): return {"Type":"Variable","VariableName":name}
def attachment(ref): return {"WFSerializationType":"WFTextTokenAttachment","Value":ref}
def token(text, *refs):
    marks=[i for i,c in enumerate(text) if c=="\ufffc"]
    assert len(marks)==len(refs)
    return {"WFSerializationType":"WFTextTokenString","Value":{"string":text,"attachmentsByRange":{f"{{{i}, 1}}":r for i,r in zip(marks,refs)}}}
config=copy.deepcopy(actions[50])
p=config["WFWorkflowActionParameters"]
p["UUID"]=uid()
p["WFHTTPMethod"]="GET"
p["WFURL"]["Value"]["string"]=p["WFURL"]["Value"]["string"].replace("/catalog","/config")
del p["WFHTTPBodyType"],p["WFJSONValues"]
dictionary=action("detect.dictionary",UUID=uid(),WFInput=attachment(output(p["UUID"],"Contents of URL")))
get=action("getvalueforkey",UUID=uid(),WFDictionaryKey=token("horizonDays"),WFGetDictionaryValueType="Value",WFInput=attachment(output(dictionary["WFWorkflowActionParameters"]["UUID"],"Dictionary")))
text=action("gettext",UUID=uid(),WFTextActionText=token("\ufffc",output(get["WFWorkflowActionParameters"]["UUID"],"Dictionary Value")))
horizon=output(text["WFWorkflowActionParameters"]["UUID"],"Text")
def match_count(pattern):
    match=action("text.match",UUID=uid(),text=token("\ufffc",horizon),WFMatchTextPattern=pattern,WFMatchTextCaseSensitive=True)
    count=action("count",UUID=uid(),WFCountType="Items",Input=attachment(output(match["WFWorkflowActionParameters"]["UUID"],"Matches")))
    return [match,count], output(count["WFWorkflowActionParameters"]["UUID"],"Count")
def begin(ref,num):
    g=uid()
    return g, action("conditional",GroupingIdentifier=g,WFControlFlowMode=0,WFInput={"Type":"Variable","Variable":attachment(ref)},WFCondition=4,WFNumberValue=num)
def end(g): return action("conditional",GroupingIdentifier=g,WFControlFlowMode=2,UUID=uid())
# Validate the server preference before accessing any calendar.
config_actions=[config,dictionary,get,text]
checks, cnt = match_count(r"^(30|60|90|180|300)$")
g, cond=begin(cnt,0)
config_actions += checks+[cond,action("showresult",Text=token("Durée H+ indisponible. Relance la synchronisation.")),action("exit"),end(g)]
# Five static date adjustments avoid relying on undocumented variable quantity
# serialization. Each branch uses the same validated native action as V2.
date_actions=[]
for days in (30,60,90,180,300):
    checks,cnt=match_count("^"+str(days)+"$")
    g,cond=begin(cnt,1)
    adjust=copy.deepcopy(actions[36])
    params=adjust["WFWorkflowActionParameters"]
    params["UUID"]=uid()
    params["WFDuration"]["Value"]["Magnitude"]=days
    store=action("setvariable",WFVariableName="horizonEnd",WFInput=attachment(output(params["UUID"],"Date ajustée")))
    date_actions += checks+[cond,adjust,store,end(g)]
# Preserve the existing calendar query/date formatting; only its ending date changes.
old_end=actions[36]["WFWorkflowActionParameters"]["UUID"]
def replace_end(obj):
    if isinstance(obj,dict):
        if obj.get("OutputUUID")==old_end:
            obj.clear();obj.update(var("horizonEnd"))
        else:
            for v in obj.values():replace_end(v)
    elif isinstance(obj,list):
        for v in obj:replace_end(v)
remaining=copy.deepcopy(actions[37:])
replace_end(remaining)
snapshot=next(a for a in remaining if a["WFWorkflowActionIdentifier"].endswith("downloadurl") and a["WFWorkflowActionParameters"]["WFURL"]["Value"]["string"].endswith("/snapshot"))
snapshot["WFWorkflowActionParameters"]["WFJSONValues"]["Value"]["WFDictionaryFieldValueItems"].append({"WFKey":token("horizonDays"),"WFItemType":0,"WFValue":token("\ufffc",horizon)})
workflow["WFWorkflowActions"]=actions[:34]+config_actions+actions[34:36]+date_actions+remaining
# Check graph integrity, endpoint allowlist, and absence of embedded pairing/sync credentials.
new=workflow["WFWorkflowActions"]
ids={a["WFWorkflowActionParameters"]["UUID"] for a in new if "UUID" in a["WFWorkflowActionParameters"]}
assert len(ids)==sum("UUID" in a["WFWorkflowActionParameters"] for a in new)
def verify(v):
    if isinstance(v,dict):
        if v.get("Type")=="ActionOutput":assert v["OutputUUID"] in ids
        for child in v.values():verify(child)
    elif isinstance(v,list):
        for child in v:verify(child)
    elif isinstance(v,str):assert not re.search(r"hp-(?:sync|pair)\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}",v)
verify(workflow)
urls=[a["WFWorkflowActionParameters"]["WFURL"]["Value"]["string"] for a in new if a["WFWorkflowActionIdentifier"].endswith("downloadurl")]
assert all(u.startswith("https://control-center-fmy-v2.vercel.app/api/calendar/iphone-multi/device/") for u in urls)
assert [u.rsplit("/",1)[1] for u in urls]==["pair","config","catalog","snapshot"]
assert [a["WFWorkflowActionParameters"]["WFDuration"]["Value"]["Magnitude"] for a in new if "WFDuration" in a["WFWorkflowActionParameters"]]==[30,60,90,180,300]
assert new[2]["WFWorkflowActionParameters"]==actions[2]["WFWorkflowActionParameters"]
target.write_bytes(plistlib.dumps(workflow,fmt=plistlib.FMT_BINARY,sort_keys=False))
print(f"Verified {len(new)} actions, {len(ids)} action IDs, 5 horizons, no embedded credential.")
