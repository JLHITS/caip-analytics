"""Run the pinned CLI in a per-request, in-memory working directory."""
import base64
import io
import json
import sys
import tempfile
import zipfile
from contextlib import redirect_stdout
from pathlib import Path

sys.path[:0] = ["/builder/scripts", "/bridge"]
import diagram
import rptfile
import s1build
import s1codelist


def encoded(data):
    return base64.b64encode(data).decode("ascii")


def report_information(plan, rpt, terms):
    """Draw from the finished file itself. A hub has no file, so use the same definitions as its manual steps."""
    file = rptfile.loads(rpt.read_bytes()) if rpt.exists() else s1build.build(plan)
    try:
        return diagram.structure(file, terms)
    except (KeyError, IndexError, ValueError):
        return None  # The checked file still goes out. The page says there is no diagram.


def generate(plan_json, options_json):
    settings = json.loads(options_json)
    address = settings["address"]
    statuses = settings["statuses"]
    plan = json.loads(plan_json)
    if statuses != ["active"]:
        # Expand library registers with the skill's own join substitution. Persist
        # explicit status criteria in plan.json so a standalone rebuild is identical.
        reports = s1build.expand(plan)
        plan["include"] = []
        plan["reports"] = reports
        for spec in reports:
            spec.setdefault("where", []).append({"ask": "status", "is": statuses})
        plan_json = json.dumps(plan, ensure_ascii=False)
    # Never evaluate a model response as Python. Only a fixed CAIP plan is passed here.
    with tempfile.TemporaryDirectory() as tmp, redirect_stdout(io.StringIO()):
        source = Path(tmp) / "request.json"
        source.write_text(plan_json, encoding="utf-8")
        bundle = Path(tmp) / "handover"
        options = ["--source-address", address] if address else ["--offline"]
        if s1build.main([*options, "--bundle", str(source), str(bundle)]):
            raise ValueError("Could not build definitions")
        manifest = json.loads((bundle / "manifest.json").read_text(encoding="utf-8"))
        criteria = (bundle / "criteria.txt").read_text(encoding="utf-8-sig")
        rpt = bundle / "report.rpt"
        if "NOT READ" in criteria or rpt.exists() != (plan["unit"] == "practice"):
            raise ValueError("Unexpected report scope or unread settings")
        if rpt.exists() and s1build.main(["--check", str(bundle / "plan.json"), str(rpt)]):
            raise ValueError("Read-back mismatch")
        if rpt.exists():
            expected = "configured" if address else "offline"
            if manifest["report_file"]["mode"] != expected:
                raise ValueError("Incorrect import mode")
        # The builder checks the file structure. Keep clinical completion distinct.
        outstanding = [line for line in plan.get("assumptions", [])
                       if " - PLACEHOLDER - Complete in SystmOne Code Browser - " in line]
        if outstanding:
            manifest["incomplete"] = True
            manifest["completion_required"] = outstanding
            manifest["release_instructions"] = plan["purpose"]
            (bundle / "manifest.json").write_text(
                json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w") as output:
            for file in sorted(bundle.iterdir()):
                output.writestr(file.name, file.read_bytes())
        return json.dumps({
            "manifest": manifest,
            "criteria": criteria,
            "structure": report_information(plan, rpt, settings.get("terms")),
            "rpt": encoded(rpt.read_bytes()) if rpt.exists() else None,
            "zip": encoded(archive.getvalue()),
        })


def dispatch(action, payload, extra):
    if action == "generate":
        return generate(payload, extra)
    if action == "catalogue":
        return json.dumps(s1codelist.catalogue(payload))
    if action == "review":
        return json.dumps(s1codelist.review(json.loads(extra), payload))
    if action == "selection":
        choice = json.loads(extra)
        return json.dumps(s1codelist.selection(json.loads(payload), choice["sha256"], choice.get("only")))
    raise ValueError("Unsupported operation")


dispatch
