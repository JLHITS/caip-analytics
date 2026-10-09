"""Build a pinned England QOF catalogue from the official NHS downloads.

Usage: python scripts/import-qof-catalogue.py qof-research.local
Reads downloaded ZIPs only. Does not execute workbook macros or round IDs.
See docs/SYSTMONE_TEMPLATE_CREATOR.md for source URLs and refresh procedure.
"""
import csv
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
RULES_URL = "https://digital.nhs.uk/data-and-information/data-collections-and-data-sets/data-collections/primary-care-business-rules/business-rules/quality-and-outcomes-framework-qof-business-rules-v51-2026"
PORTAL_URL = "https://digital.nhs.uk/data-and-information/data-collections-and-data-sets/data-collections/primary-care-business-rules/quality-and-outcome-framework-qof-business-rules/primary-care-domain-reference-set-portal"
PINNED_HASHES = {
    "qof-v51.zip": "f47db549c4c54db56ea98b541a0bd00ccef5dc547baf22a3d1ec3d0e0416ec19",
    "refsets.zip": "fe3aaab86e5156d2435e0f0f9e36b6c7947acb1e3b1be754795baf6d5c935d7d",
    "expanded.zip": "4d61f222e48673b4f002082a4fa76762f48860e1681d9be05b78d9a308089959",
}


def text(element, namespace=W):
    return " ".join("".join(t.text or "" for t in p.iter(namespace + "t"))
                    for p in element.iter(namespace + "p")).strip()


def workbook_rows(payload):
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = ["".join(t.text or "" for t in si.iter(S + "t"))
                       for si in ET.fromstring(archive.read("xl/sharedStrings.xml")).iter(S + "si")]
        root = ET.fromstring(archive.read("xl/worksheets/sheet1.xml"))
        for row in root.iter(S + "row"):
            values = [""] * 8
            for cell in row.findall(S + "c"):
                letters = re.match(r"[A-Z]+", cell.attrib["r"])[0]
                column = 0
                for letter in letters:
                    column = column * 26 + ord(letter) - 64
                if column > 8:
                    continue
                value = cell.findtext(S + "v", "")
                if cell.attrib.get("t") == "s":
                    value = strings[int(value)]
                elif cell.attrib.get("t") == "inlineStr":
                    value = "".join(t.text or "" for t in cell.iter(S + "t"))
                values[column - 1] = value
            yield values


def read_rules(payload):
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        root = ET.fromstring(archive.read("word/document.xml"))
    # Accept tracked changes: deleted/moved-from text is not current policy.
    for parent in root.iter():
        for child in list(parent):
            if child.tag in (W + "del", W + "moveFrom") or (child.tag == W + "tr" and child.find(W + "trPr/" + W + "del") is not None):
                parent.remove(child)
    indicators = {}
    current = None
    for node in root.find(W + "body"):
        if node.tag != W + "tbl":
            continue
        rows = [[text(cell) for cell in row.findall(W + "tc")]
                for row in node.findall(W + "tr")]
        rows = [row for row in rows if any(row)]
        if rows and rows[0][0] == "Indicator ID":
            current = None
            for row in rows[1:]:
                if re.fullmatch(r"[A-Z]+\d{3}", row[0]):
                    current = {"id": row[0], "description": row[1], "population": row[2], "logic": []}
                    indicators[row[0]] = current
        elif current and rows and rows[0][0] in ("Denominator", "Numerator"):
            current["logic"].append({"part": rows[0][0], "rows": rows[1:]})
    return indicators


def main(directory):
    inputs = {name: directory / name for name in ("qof-v51.zip", "refsets.zip", "expanded.zip")}
    sources = {name: hashlib.sha256(path.read_bytes()).hexdigest() for name, path in inputs.items()}
    if sources != PINNED_HASHES:
        raise ValueError("Source downloads changed. Audit versions/dates/schema, then update the pins before importing.")
    with zipfile.ZipFile(inputs["refsets.zip"]) as archive:
        def table(suffix):
            name = "20260717_PCD_" + suffix + "_v2.txt"
            return csv.DictReader(io.StringIO(archive.read(name).decode("utf-8-sig")), delimiter="\t")
        outputs = [r for r in table("Output_Descriptions") if r["Service_ID"] == "QOF"]
        output_clusters = {r["Output_ID"]: set() for r in outputs}
        for row in table("Refset_Content_by_Output"):
            if row["Output_ID"] in output_clusters:
                output_clusters[row["Output_ID"]].add(row["Cluster_ID"])

    rulesets = {}
    clusters = {}
    with zipfile.ZipFile(inputs["expanded.zip"]) as archive:
        for name in sorted(archive.namelist()):
            match = re.fullmatch(r"QOF_(.+)_(51\.\d)_Expanded_cluster_list_20260717.xlsx", name)
            if not match:
                continue
            area, version = match.groups()
            area_clusters = set()
            started = False
            for row in workbook_rows(archive.read(name)):
                if row[0] == "Coding ID":
                    started = True
                    continue
                if not started or row[0] != "SNOMED CT":
                    continue
                _, cid, description, code, term, kind, refset, active = row
                if not re.fullmatch(r"\d{6,18}", code) or not re.fullmatch(r"\^\d{6,18}", refset):
                    raise ValueError("Identifier must be exact text digits: " + str(row))
                cluster = clusters.setdefault(cid, {"description": description, "refsetId": refset[1:], "kind": kind, "codes": {}})
                if cluster["refsetId"] != refset[1:]:
                    raise ValueError("Conflicting refset " + cid)
                if active not in ("0", "1"):
                    raise ValueError("Unknown active status")
                entry = [code, term, active == "1"]
                if code in cluster["codes"] and cluster["codes"][code] != entry:
                    raise ValueError("Conflicting concept " + code)
                cluster["codes"][code] = entry
                area_clusters.add(cid)
            rulesets[area] = {"version": version, "clusters": sorted(area_clusters), "indicators": [], "registers": []}

    documents = {}
    with zipfile.ZipFile(inputs["qof-v51.zip"]) as archive:
        for name in archive.namelist():
            if name.endswith(".docx"):
                for indicator_id, indicator in read_rules(archive.read(name)).items():
                    if indicator_id in documents:
                        raise ValueError("Duplicate indicator " + indicator_id)
                    documents[indicator_id] = indicator
    for row in outputs:
        ruleset = rulesets[row["Ruleset_ID"]]
        oid = row["Output_ID"]
        entry = {"id": oid, "description": row["Output_Description"], "clusters": sorted(output_clusters[oid])}
        if row["Type"] == "O":
            if oid not in documents:
                raise ValueError("Missing business rules for " + oid)
            entry.update(documents[oid])
            ruleset["indicators"].append(entry)
        else:
            ruleset["registers"].append(entry)
    if len(rulesets) != 19 or len(outputs) != 77:
        raise ValueError("Unexpected scope: audit the new release before importing")
    for cluster in clusters.values():
        cluster["codes"] = sorted(cluster["codes"].values(), key=lambda row: row[0])
    data = {"nation": "England", "year": "2026/27", "release": "QOF v51", "rulesDate": "2026-07-17",
            "codeSnapshotDate": "2026-09-24", "snomedReleaseDate": "2026-06-03", "outputMappingDate": "2026-07-17",
            "sourceUrls": [RULES_URL, PORTAL_URL], "inputSha256": sources,
            "rulesets": rulesets, "clusters": dict(sorted(clusters.items()))}
    target = Path(__file__).resolve().parents[1] / "api" / "_data" / "qof-v51.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Imported {len(rulesets)} areas, {len(documents)} indicators, {len(clusters)} clusters, "
          f"{sum(len(c['codes']) for c in clusters.values())} memberships into {target}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
