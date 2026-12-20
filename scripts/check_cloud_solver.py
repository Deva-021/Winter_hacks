"""Operator integration check using Lambda test events, independent of browser auth.
Creates a disposable synthetic wedding with no real guests. Uses AWS CLI IAM permissions.
"""
import json
from urllib.request import Request, urlopen
from direct_release import outputs, STACK
import tempfile
import uuid
import subprocess
import time
from pathlib import Path


def main():
    actor = "release-check-" + uuid.uuid4().hex
    with tempfile.TemporaryDirectory() as directory:
        request = Path(directory, "request.json")
        response = Path(directory, "response.json")

        def call(path, body=None):
            request.write_text(json.dumps({
                "httpMethod": "POST" if body is not None else "GET",
                "path": "/api/v1/weddings" + path,
                "requestContext": {"authorizer": {"claims": {"cognito:username": actor}}},
                "body": json.dumps(body or {})
            }), encoding="utf8")
            subprocess.run(["aws","lambda","invoke","--no-cli-pager","--function-name","warmseat-api-production",
                            "--payload","fileb://" + str(request), str(response)],
                           check=True, stdout=subprocess.DEVNULL)
            raw = json.loads(response.read_bytes())
            if raw.get("statusCode") not in (200, 201, 202):
                raise RuntimeError(raw)
            return json.loads(raw["body"])

        root = "/" + call("", {"name":"Gulmarg integration check"})["weddingId"]
        print(root, call(root+"/demo-data", {"confirm":True,"size":400,"scene":"gulmarg"}), flush=True)
        jobs = root+"/optimization/jobs"
        def solve():
            job = call(jobs, {"timeLimitSec":8})
            for _ in range(40):
                current = call(jobs+"/"+job["jobId"])
                if current["status"] == "FAILED":
                    raise RuntimeError(current)
                if current["status"] == "SUCCEEDED":
                    break
                time.sleep(3)
            else:
                raise TimeoutError(job["jobId"])
            assert current["result"]["status"] == "FEASIBLE", current
            return call(root+"/plans/"+str(current["result"]["planVersion"]))

        plan = solve()
        assigned = plan["assignments"]
        tables = {t["tableId"]:t for t in call(root+"/tables")["tables"]}
        families = call(root+"/households")["households"]
        guests = [g for h in families for g in h["members"]
                  if g["rsvpStatus"] == "confirmed"]
        assert len(assigned) == 400 and set(assigned) == {g["guestId"] for g in guests}
        assert all(list(assigned.values()).count(t) <= tables[t]["capacity"] for t in set(assigned.values()))
        print("Seated",len(assigned),"warm tables",sum(t["zone"]=="warm" for t in tables.values()),
              "status",plan["status"], "explanations",len(plan.get("explanations",{})))


        assert all(tables[assigned[g["guestId"]]]["wheelchairAccessible"] for g in guests if g["wheelchair"])
        elders = [g for g in guests if g["ageGroup"] == "elderly"]
        cold = sum(tables[assigned[g["guestId"]]]["zone"] == "draught" for g in elders)
        print("Elders", len(elders), "in draught", cold, "accessible placements",
              sum(bool(g["wheelchair"]) for g in guests))
        assert cold == 0
        uncles = [g["guestId"] for g in guests if g["name"] in ("Rajesh Malhotra", "Suresh Malhotra")]
        assert len(uncles) == 2 and assigned[uncles[0]] != assigned[uncles[1]]
        call(root+"/plans/1/approve", {})
        family = next(h for h in families if h["householdId"] == "hh_chopra")
        url = outputs(STACK)["PublicApiBase"] + "/api/v1/public/rsvp/" + family["inviteCode"]
        data = {"attending":{g["guestId"]:True for g in family["members"]}, "idempotencyKey":actor}
        request_rsvp = Request(url, data=json.dumps(data).encode(),headers={"Content-Type":"application/json"})
        with urlopen(request_rsvp, timeout=25) as reply:
            assert json.load(reply)["needsReplan"]
        new = solve()
        assert len(new["assignments"])==403
        assert all(new["assignments"].get(g) == t for g,t in assigned.items())
        assert call(root+"/plans/1")["status"]=="approved"
        print("Replan",new["version"],new["comparison"])
        feed = call(root+"/activity")["activity"]
        assert any(a.get("data",{}).get("source")=="warmseat.app" for a in feed)
        print("EventBridge notification received")
        for kind in ("guest-assignments-csv","planner-report-pdf"):
            export = call(root+"/exports/"+kind)
            with urlopen(export["url"],timeout=20) as download:
                assert len(download.read())==export["sizeBytes"]>0
            print(kind,export["sizeBytes"])

        # Exercise a new plus-one against the approved plan and replay the same reply.
        extra = {**data, "plusOnes": 1, "idempotencyKey": actor + "-extra"}
        for replay in (False, True):
            req = Request(url, data=json.dumps(extra).encode(),
                          headers={"Content-Type": "application/json"})
            with urlopen(req, timeout=25) as reply:
                result = json.load(reply)
            assert result["plusOnesAdded"] == 1 and result["attending"] == 5
            assert result["needsReplan"] and bool(result.get("idempotentReplay")) == replay
        with urlopen(url, timeout=25) as reply:
            current_members = json.load(reply)["members"]
        assert len(current_members) == 5
        decline = {"attending": {m["guestId"]: False for m in current_members},
                   "idempotencyKey": actor + "-decline"}
        with urlopen(Request(url, data=json.dumps(decline).encode(),
                             headers={"Content-Type": "application/json"}), timeout=25) as reply:
            result = json.load(reply)
        assert result["attending"] == 0 and result["needsReplan"]
        assert call(root + "/plans/1")["status"] == "approved"
        print("Post-approval plus-one, repeat RSVP and full decline passed")


if __name__ == "__main__":
    main()
