"""Review a pinned, published CTV3 list. Networking is opt-in and separate from s1build."""
import csv
import datetime
import hashlib
import io
import json
import re

ORIGIN = "https://www.opencodelists.org"
CATALOGUE = ORIGIN + "/api/v1/codelist/?coding_system_id=ctv3&include-users"
MAX_BYTES = 2_000_000
MAX_CODES = 5000  # keep one exact-match field comfortably within the file's byte limit
CODE = {"code", "ctv3id", "ctv3code", "ctv3_id", "id"}
TERM = {"term", "description", "ctv3preferredtermdesc", "readterm/ctv3preferredtermdesc",
        "ctv3_description", "ctv3_name", "readterm", "ctv3term"}
CAUTION = ("Published CTV3 list for local review. Confirm the meaning, currency, missing codes "
           "and local availability in SystmOne. Only listed codes count. No automatic descendants.")


def _label(value, limit):
    if not isinstance(value, str):
        raise ValueError("Invalid label in OpenCodelists.")
    text = " ".join(value.split())
    if (not text or len(text) > limit or
            re.search(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]", text)):
        raise ValueError("Unusable label in OpenCodelists.")
    return text


def catalogue(text):
    """Allow only paths reconstructed from the CTV3 metadata. A tag alone can change."""
    entries = {}
    for item in json.loads(text)["codelists"]:
        base = item["full_slug"]
        if item["coding_system_id"] != "ctv3" or not re.fullmatch(r"(?:user/)?[\w-]+/[\w-]+", base, re.ASCII):
            continue
        for version in item["versions"]:
            key = version["hash"]
            tag = version.get("tag") or key
            if (version["status"] != "published" or version["downloadable"] is not True
                    or not re.fullmatch("[a-f0-9]{8}", key)
                    or not re.fullmatch(r"[\w-][\w.-]*", tag, re.ASCII)
                    or version["full_slug"] != base + "/" + tag):
                continue
            if key in entries:
                raise ValueError("Ambiguous version identifier.")
            url = ORIGIN + "/codelist/" + base + "/"
            entries[key] = dict(version=key, name=_label(item["name"], 250), owner=base.rsplit("/", 1)[0],
                                tag=tag, updated=datetime.date.fromisoformat(version["updated_date"]).isoformat(),
                                url=url + key + "/", tagged=url + tag + "/")
    if not entries:
        raise ValueError("No published CTV3 versions found. Check OpenCodelists.")
    return list(entries.values())


def find(entries, query):
    words = query.casefold().split()
    return [e for e in entries if all(word in (e["name"] + " " + e["url"] + " " + e["tagged"]).casefold()
                                     for word in words)]


def resolve(entries, reference):
    matches = [e for e in entries if reference == e["version"] or
               reference.rstrip("/") + "/" in (e["url"], e["tagged"])]
    if len(matches) != 1:
        raise ValueError("Choose one published, downloadable CTV3 version by its hash or version URL.")
    return matches[0]


def review(entry, text):
    """Read a full UTF-8 CSV. Never drop malformed rows, normalise case or pad codes."""
    rows = csv.reader(io.StringIO(text.removeprefix("\ufeff"), newline=""), strict=True)
    header = [s.strip().casefold() for s in next(rows, [])]
    codes = [i for i, name in enumerate(header) if name in CODE]
    terms = [i for i, name in enumerate(header) if name in TERM]
    if len(codes) != 1 or len(terms) != 1:
        raise ValueError("Expected one CTV3 code column and one term column.")
    members = {}
    for row in rows:
        if len(row) != len(header):
            raise ValueError("Incomplete CSV row.")
        code = row[codes[0]]
        if not re.fullmatch(r"[A-Za-z0-9.]{5}", code) or code == ".....":
            raise ValueError("Invalid or root CTV3 code. Check the list in OpenCodelists.")
        term = _label(row[terms[0]], 500)
        if members.setdefault(code, term) != term:
            raise ValueError("One code has conflicting descriptions. Review the original list.")
    if not 1 <= len(members) <= MAX_CODES:
        raise ValueError(f"Choose a list of 1 to {MAX_CODES} distinct codes.")
    return dict(**entry, sha256=hashlib.sha256(text.encode("utf-8")).hexdigest(),
                checked=datetime.datetime.now(datetime.timezone.utc).date().isoformat(),
                count=len(members), rows=list(members.items()))


def selection(data, sha256, only=None):
    if sha256 != data["sha256"]:
        raise ValueError("CSV differs from the reviewed copy. Review the version again.")
    members = dict(data["rows"])
    if only is not None:
        if not only or len(only) != len(set(only)) or not set(only) <= members.keys():
            raise ValueError("Choose distinct codes from this version or use the entire list.")
        include = set(only)
        members = {k: v for k, v in members.items() if k in include}
    source = (f"OpenCodelists CTV3 | {data['name']} | {data['url']} | checked {data['checked']} UTC | "
              f"{len(members)} of {data['count']} exact codes | CSV SHA-256 {sha256}")
    terms = " | ".join(code + " " + label for code, label in members.items())
    return {"source": source, "caution": CAUTION, "codes": list(members), "because": source + " | " + terms}


def apply(plan, version, selected, which):
    """Replace exactly one matching gap. A different or unresolved list stays a gap."""
    import s1build
    s1build.build(plan)
    matches = [item for report in plan["reports"] for item in report.get("where", [])
               if item.get("ask") == "to agree" and item.get("what") == "OpenCodelists " + version]
    if len(matches) != 1:
        raise ValueError("The plan needs exactly one 'to agree' gap named OpenCodelists " + version)
    matches[0].clear()
    matches[0].update(ask="codes", system="ctv3", which=which, exactly=selected["codes"], because=selected["because"])
    plan.setdefault("sources", []).append(selected["source"])
    if CAUTION not in plan.setdefault("assumptions", []):
        plan["assumptions"].append(CAUTION)
    s1build.build(plan)
    return plan


def _get(url, kind):
    from urllib.request import build_opener, HTTPRedirectHandler, Request
    from s1build import VERSION

    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None

    request = Request(url, headers={"Accept": kind, "User-Agent": f"SystmOneReportBuilder/{VERSION} "
                                   "(+https://github.com/JLHITS/systmone-report-builder)"})
    with build_opener(NoRedirect).open(request, timeout=15) as response:
        if response.status != 200 or response.headers.get_content_type() != kind:
            raise ValueError("Unexpected OpenCodelists response.")
        raw = response.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES or int(response.headers.get("Content-Length", len(raw))) != len(raw):
            raise ValueError("Oversized or incomplete response.")
        return raw.decode("utf-8")


def main(argv=None):
    import argparse
    import http.client
    from pathlib import Path
    import s1build

    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest="command", required=True)
    commands.add_parser("search").add_argument("query", help="Filter public list names and version URLs locally")
    commands.add_parser("review").add_argument("version", help="Version hash or published version URL")
    insert = commands.add_parser("apply", help="Resolve one matching gap and save a new plan")
    insert.add_argument("version")
    insert.add_argument("--sha256", required=True, help="Digest displayed at review")
    insert.add_argument("--which", choices=["any", "earliest", "latest"], required=True)
    insert.add_argument("--only", action="append", help="Restrict to this exact reviewed code. Repeat for more.")
    insert.add_argument("plan", type=Path)
    insert.add_argument("output", type=Path)
    args = cli.parse_args(argv)
    try:
        entries = catalogue(_get(CATALOGUE, "application/json"))
        if args.command == "search":
            result = find(entries, args.query)
        else:
            entry = resolve(entries, args.version)
            data = review(entry, _get(entry["url"] + "download.csv", "text/csv"))
            if args.command == "review":
                result = data
            else:
                selected = selection(data, args.sha256, args.only)
                plan = apply(s1build._json(args.plan), data["version"], selected, args.which)
                with args.output.open("x", encoding="utf-8") as out:
                    json.dump(plan, out, ensure_ascii=False, indent=2, allow_nan=False)
                    out.write("\n")
                result = {"source": selected["source"], "review": CAUTION}
        print(json.dumps(result, ensure_ascii=True, indent=2))
    except (OSError, http.client.HTTPException):
        cli.error("Fetch or file operation failed. Check connectivity and use a fresh output path.")
    except (KeyError, TypeError, AttributeError, csv.Error, UnicodeError, json.JSONDecodeError):
        cli.error("Unexpected catalogue, CSV or plan format. Check the source.")
    except ValueError as e:
        cli.error(str(e))


if __name__ == "__main__":
    main()
