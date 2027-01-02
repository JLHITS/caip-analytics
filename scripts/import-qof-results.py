"""Turn an official England QOF results release into one compact CSV per year.

Usage:
  python -I scripts/import-qof-results.py 2025-26 <QOF 2526.zip> [--output src/assets/qof]

The ZIP is NHS England's practice-level "raw data" download for the
"Quality and Outcomes Framework" annual publication. It unpacks to about 100 MB
of long-format CSV, so only this one-row-per-practice extract is committed.
Nothing is estimated or rounded: every number is copied from the release.

Columns
  PRACTICE_CODE, SUB_ICB_CODE   practice and the sub-ICB it sat in that year
  LIST                          whole registered list used for all-age registers
  R_<group>                     patients on the register (group code from the release;
                                HFLVSD is the second heart failure register)
  L_<group>                     cohort size for age-restricted registers only
  N_/D_/P_/A_<indicator>        numerator, denominator, personalised care
                                adjustments and achieved points

See docs/QOF_COMPASS.md for source URLs and the refresh procedure.
"""
import argparse
import csv
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path

SOURCES = {
    "2025-26": {
        "url": "https://files.digital.nhs.uk/C6/77B386/QOF%202526.zip",
        "sha256": "139b183addad18c3e55a5e7fcb0e12e22523480a45f008086deed4759306cf31",
        "published": "NHS England, Quality and Outcomes Framework 2025-26",
    },
    "2024-25": {
        "url": None,
        "sha256": "334910d5a22467467c886ff204e82a0dcaef41354193084ef900358574eaec39",
        "published": "NHS England, Quality and Outcomes Framework 2024-25",
    },
}

MEASURES = {"NUMERATOR": "N", "DENOMINATOR": "D", "PCAS": "P", "ACHIEVED_POINTS": "A"}
PRACTICE_CODE = re.compile(r"^[A-Z][0-9A-Z]\d{4}$|^[A-Z]\d{5}$")


def rows(archive, name):
    payload = archive.read(name)
    try:
        content = payload.decode("utf-8-sig")
    except UnicodeDecodeError:
        # The 2025-26 indicator map was saved from Excel with Windows punctuation.
        content = payload.decode("cp1252")
    yield from csv.DictReader(io.StringIO(content, newline=""))


def number(value):
    """Canonical text for a published number: 113.0 -> 113, 4.6700 -> 4.67."""
    value = (value or "").strip()
    if not value:
        return ""
    parsed = float(value)
    if parsed < 0:
        raise ValueError(f"Negative QOF value: {value}")
    return str(int(parsed)) if parsed == int(parsed) else repr(round(parsed, 4))


def find(names, pattern):
    matches = [name for name in names if re.search(pattern, name)]
    if len(matches) != 1:
        raise ValueError(f"Expected one file matching {pattern}, found {matches}")
    return matches[0]


def build(payload, year):
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        names = archive.namelist()
        prevalence = find(names, r"PREVALENCE_\d{4}\.csv$")
        geography = find(names, r"MAPPING_NHS_GEOGRAPHIES_\d{4}\.csv$")
        indicator_map = find(names, r"MAPPING_INDICATORS_\d{4}\.csv$")
        regions = sorted(name for name in names if re.search(r"ACHIEVEMENT_.*\.csv$", name))
        if len(regions) != 7:
            raise ValueError(f"Expected seven regional achievement files, found {len(regions)}")

        sub_icb = {}
        for row in rows(archive, geography):
            code = row.get("SUB_ICB_ODS_CODE") or row.get("SUB_ICB_LOC_ODS_CODE")
            if not code:
                raise ValueError(f"No sub-ICB column in {geography}: {list(row)}")
            sub_icb[row["PRACTICE_CODE"]] = code

        points = {}
        for row in rows(archive, indicator_map):
            points[row["INDICATOR_CODE"]] = float(row["INDICATOR_POINT_VALUE"] or 0)

        practices, groups, cohorts = {}, {}, {}
        for row in rows(archive, prevalence):
            code, group = row["PRACTICE_CODE"], row["GROUP_CODE"]
            # From 2025-26 heart failure has two registers under one group code:
            # everyone with heart failure, and those with left ventricular
            # systolic dysfunction (reduced ejection fraction).
            if "LVSD" in row.get("REGISTER_NAME", ""):
                group = "HFLVSD"
            if not PRACTICE_CODE.match(code):
                raise ValueError(f"Unexpected practice code {code}")
            size = number(row["REGISTER_SIZE"] if "REGISTER_SIZE" in row else row["REGISTER"])
            listed = number(row["PRACTICE_LIST_SIZE"])
            record = practices.setdefault(code, {})
            groups[group] = True
            if f"R_{group}" in record:
                raise ValueError(f"{code} has two {group} registers")
            record[f"R_{group}"] = size
            if row["PATIENT_LIST_TYPE"] == "TOTAL":
                if record.setdefault("LIST", listed) != listed:
                    raise ValueError(f"{code} has two whole-list sizes")
            else:
                cohorts[group] = row["PATIENT_LIST_TYPE"]
                record[f"L_{group}"] = listed

        measured, seen = {}, set()
        for region in regions:
            for row in rows(archive, region):
                prefix = MEASURES.get(row["MEASURE"])
                code, indicator = row["PRACTICE_CODE"], row["INDICATOR_CODE"]
                if not prefix or code not in practices:
                    if prefix and code not in practices:
                        raise ValueError(f"{code} has achievement but no prevalence")
                    continue
                key = (code, indicator, prefix)
                if key in seen:
                    raise ValueError(f"Duplicate achievement row: {key}")
                seen.add(key)
                practices[code][f"{prefix}_{indicator}"] = number(row["VALUE"])
                measured.setdefault(indicator, set()).add(prefix)

    # Register-only and quality-improvement items have no percentage to carry.
    indicators = sorted(code for code, found in measured.items() if "D" in found)
    missing = sorted(code for code in practices if code not in sub_icb)
    if missing:
        raise ValueError(f"No geography for {missing[:5]}")

    header = ["PRACTICE_CODE", "SUB_ICB_CODE", "LIST"]
    header += [f"R_{group}" for group in sorted(groups)]
    header += [f"L_{group}" for group in sorted(cohorts)]
    header += [f"{prefix}_{code}" for code in indicators for prefix in "NDPA"]
    table = [
        [code, sub_icb[code]] + [practices[code].get(column, "") for column in header[2:]]
        for code in sorted(practices)
    ]
    meta = {
        "schema": "caip.app/qof-source",
        "version": 1,
        "year": year,
        "publisher": SOURCES[year]["published"],
        "sourceUrl": SOURCES[year]["url"],
        "sourceSha256": hashlib.sha256(payload).hexdigest(),
        "practices": len(table),
        "cohorts": {group: cohorts[group] for group in sorted(cohorts)},
        "maximumPoints": round(sum(points.values()), 2),
        "indicatorPoints": {code: points[code] for code in indicators if code in points},
    }
    return header, table, meta


def main():
    parser = argparse.ArgumentParser(description="Import an official QOF results ZIP")
    parser.add_argument("year", choices=sorted(SOURCES))
    parser.add_argument("zip", type=Path)
    parser.add_argument("--output", type=Path, default=Path("src/assets/qof"))
    parser.add_argument("--allow-new-hash", action="store_true",
                        help="accept a ZIP whose SHA-256 is not the pinned one (then update SOURCES)")
    args = parser.parse_args()

    payload = args.zip.read_bytes()
    digest = hashlib.sha256(payload).hexdigest()
    if digest != SOURCES[args.year]["sha256"] and not args.allow_new_hash:
        sys.exit(f"SHA-256 {digest} does not match the pinned {args.year} release.")

    header, table, meta = build(payload, args.year)
    extract = io.StringIO()
    writer = csv.writer(extract, lineterminator="\n")
    writer.writerow(header)
    writer.writerows(table)
    extract = extract.getvalue().encode("utf-8")
    # A deployment loads a year again when its details change, so they have to
    # change whenever the figures do.
    meta["extractSha256"] = hashlib.sha256(extract).hexdigest()
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / f"qof-results-{args.year}.csv").write_bytes(extract)
    (args.output / f"qof-results-{args.year}.meta.json").write_text(
        json.dumps(meta, indent=2, sort_keys=False) + "\n", encoding="utf-8")
    print(f"{args.year}: {len(table):,} practices, {len(header)} columns, "
          f"{meta['maximumPoints']} points available")


if __name__ == "__main__":
    main()
