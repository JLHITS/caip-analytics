"""The finished definitions as a joining diagram, worded like SystmOne's Report Information window.

Everything here is read from the built definitions, never from the plan or the chat, so the
diagram shows what the file holds. A setting without matched wording uses the builder's own
read-back. An unknown kind of join raises, because a diagram that is wrong is worse than none.
"""
import s1build
from rptfile import NONE

WHICH = {1103: "Selecting only the most recent matching code", 1104: "Selecting only the earliest matching code",
         1107: "Selecting only the most recent matching code", 1108: "Selecting only the earliest matching code"}
SIGNS = {6: "<", 7: ">", 8: "<=", 9: ">="}
MEASURES = {"1": ("Height", "m"), "2": ("Weight", "Kg"), "3": ("BMI", "Kg/m²")}
REGISTERED = ((1, "GMS"), (16, "Applied"), (2, "Private"), (4, "Temporary"), (8, "Other"), (32, "Blank"), (64, "Walk-in"), (512, "Online User"))
STATUSES = ((1, "active"), (2, "deceased"), (4, "deducted"))
SEXES = {"F": "female", "M": "male", "I": "indeterminate", "U": "unknown sex"}
DATES = {0: "on", 6: "before", 7: "after"}
AGAINST = {0: "on", 6: "after", 7: "before", 8: "on or after", 9: "on or before"}
# What the block to the right means for the one on its left: in it, not in it, or in any one (2, 17) or so many (7) of several.
JOINS = {0: ("IN", "in"), 1: ("NOT IN", "out"), 2: ("IN", "any"), 3: ("EARLIEST IN", "in"), 4: ("LATEST IN", "in"), 7: ("IN", "any"), 17: ("IN", "any")}


def _clusters():
    rows = (line.split("\t") for line in s1build.CLUSTERS.read_text(encoding="utf-8").splitlines() if line and line[0] != "#")
    return {row[0]: row[2] for row in rows if len(row) > 2}


def _listed(words, last):
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + last + words[-1]


def _day(part):
    bits = part.split(";")
    if bits[0] == "N":
        return (s1build.EPOCH + s1build.timedelta(milliseconds=int(bits[1]))).strftime("%d %b %Y")
    if bits[0] == "R" and len(bits) == 12 and bits[9:] == ["-1", "false", "0"]:
        n = int(bits[2])
        unit = {"1": "day", "5": "month"}.get(bits[1])
        if unit and n <= 0:
            return "today" if n == 0 else f"{-n} {unit}{'' if n == -1 else 's'} ago"
        year = {-1: "last year", 0: "this year", 1: "next year"}.get(n)
        day = {"1": "1st", "31": "31st (or last)"}.get(bits[5])
        if bits[1] == "3" and year and day:
            return f"{day} of {s1build.MONTHS[int(bits[6])]}, {year}"
    return s1build._say_day(part)


def _thing(report):
    kinds = {c.type_code for c in report.criteria}
    if kinds & {1302, 1301}:
        return "BP reading"
    return "numeric reading" if kinds & set(range(1002, 1008)) else "Read code"


def _reading(c, clusters):
    v = c.parameters.split("~")
    measured = c.type_code in (1002, 1003, 1004)
    name, unit = MEASURES[v[1]] if measured else (f"the {v[1]} ({clusters.get(v[1], 'described in SystmOne')}) nGMS cluster", "")
    values = [value + (f" {unit}" if unit else "") for value in v[2:]]
    limit = "" if c.operator == 10 else f" between {values[0]} and {values[1]}" if c.operator == 4 else f" {SIGNS[c.operator]} {values[0]}"
    if measured:
        return {1002: "Has a {}", 1003: "Most recent {} reading", 1004: "Without a more recent {} reading"}[c.type_code].format(name) + limit
    return {1005: "Has numeric reading in ", 1006: "Most recent numeric reading in ", 1007: "Without a more recent numeric reading in "}[c.type_code] + name + limit


def _lines(report, c, clusters, terms):
    """One criterion as the lines SystmOne shows for it."""
    kind, v, out = c.type_code, c.parameters.split("~"), []
    if kind in (1106, 1107, 1108, 1109):
        lead = "Without a more recent Read code in the " if kind == 1109 else "Has a Read code in the "
        out.append({"text": f"{lead}{v[1]} ({clusters.get(v[1], 'described in SystmOne')}) QOF cluster"})
    elif kind in (1102, 1103, 1104, 1105):
        exact, family = ([code for code in part.split(";") if code] for part in v[1:3])
        codes = [[code, terms.get(code, "")] for code in exact + family]
        if any(v[3:5]) or v[0] == "true":
            return [{"text": s1build.say(c)}]
        if len(codes) == 1 and kind != 1105:
            code, term = codes[0]
            out.append({"text": "Has a code of " + (f"{term} ({code})" if term else code) + (" or one of its children" if family else "")})
        else:
            out.append({"text": "Without a more recent Read code in..." if kind == 1105 else "Has a Read code in...", "codes": codes})
            if family:
                out.append({"text": "Including the children of " + ", ".join(family)})
    elif kind in range(1002, 1008) and (kind > 1004 or v[1] in MEASURES):
        out.append({"text": _reading(c, clusters)})
    elif kind == 1301:
        out.append({"text": "Has a BP reading"})
    elif kind == 1302 and c.operator in (6, 7) and len(v) == 3:
        out.append({"text": f"Has a BP reading {SIGNS[c.operator]} {v[1]} / {v[2]}",
                    "note": "Either number over the limit counts." if c.operator == 7 else "Both numbers must be under the limit."})
        if v[0] == "true":
            out.append({"text": "Matching on only the most recent BP reading"})
    elif kind == 1401 and (c.operator in DATES or c.operator == 4):
        ends = [_day(part) for part in v]
        out.append({"text": f"Date of {_thing(report)} " + (f"between {ends[0]} and {ends[1]}" if c.operator == 4 else f"{DATES[c.operator]} {ends[0]}")})
    elif kind == 1501 and v[-1] == "0" and c.operator in (4, 6, 7):
        if c.operator == 4:
            out.append({"text": f"Current age between {v[0]} years and {v[1]} years"})
        else:
            out.append({"text": f"Current age {SIGNS[c.operator]} {v[0]} years"})
            if c.operator == 7:
                out[-1]["note"] = f"SystmOne counts people who are already {v[0]}."
    elif kind == 1502:
        sexes = [SEXES[sex] for sex in v]
        absent = [name for sex, name in SEXES.items() if sex not in v]
        out.append({"text": f"Excluding {absent[0]} patients" if len(absent) == 1 else f"Matching only {_listed(sexes, ' & ')} patients"})
    elif kind == 1704 and not int(v[0]) & ~sum(bit for bit, _ in REGISTERED):
        out.append({"text": f"Matching to {', '.join(name for bit, name in REGISTERED if int(v[0]) & bit)} patients"})
    elif kind == 1709:
        out.append({"text": f"Including {_listed([name for bit, name in STATUSES if int(v[0]) & bit], ' & ')} patients"})
    elif kind == s1build.GROUP:
        out.append({"text": "Patients in organisation group", "note": "Choose the same group on every report in your unit.", "todo": True})
    elif kind in (s1build.GAP, s1build.HAND):
        out.append({"text": s1build.say(c), "todo": True})
    else:
        said = s1build.say(c)
        out.append({"text": said[0].upper() + said[1:]})
    if kind in WHICH:
        out.append({"text": WHICH[kind]})
    return out


def _joined(report, number, titles):
    """The lines naming each joined report, then the labels shown between the blocks."""
    several = len(report.joins) > 1
    lines = [{"text": f"Report {n} = {titles[j.joined_report_id]}"} for n, j in enumerate(report.joins, 1)]
    dated = [j for j in report.joins if j.date_operator != NONE]
    if dated and not several and dated[0].date_operator in AGAINST and not dated[0].offset_1:
        lines.append({"text": f"Date of {_thing(report)} {AGAINST[dated[0].date_operator]} date of Report 1"})
    elif dated:
        lines += [{"text": said} for said in s1build.say_joins(report, titles)]
    if several and report.joins[0].kind == 7:
        lines.append({"text": f"In at least {report.joins[0].minimum_matches} of these {len(report.joins)} reports"})
    joins = []
    for n, j in enumerate(report.joins, 1):
        label, tone = JOINS[j.kind]
        joins.append({"to": number[j.joined_report_id], "label": label + (f" Report {n}" if several else ""), "tone": tone})
    return lines, joins


def structure(file, terms=None):
    """Blocks in the order they are made, and which of them nothing else joins to. Carries no IDs and no address."""
    clusters, order = _clusters(), s1build.build_order(file)
    number = {r.report_id: n for n, r in enumerate(order)}
    titles = {r.report_id: r.title for r in order}
    place = {s1build.GAP: 0, s1build.HAND: 0, s1build.GROUP: 1723}
    blocks = []
    for r in order:
        criteria = sorted(r.criteria, key=lambda c: place.get(c.type_code, c.type_code))
        lines = [line for c in criteria for line in _lines(r, c, clusters, terms or {})]
        named, joins = _joined(r, number, titles)
        glue = f"at least {r.joins[0].minimum_matches} of {len(joins)}" if joins and r.joins[0].kind == 7 else "OR" if joins and joins[0]["tone"] == "any" else "AND"
        blocks.append({"title": r.title, "folder": r.category.replace(";", " / "), "lines": lines + named, "joins": joins, "glue": glue})
    used = {j["to"] for block in blocks for j in block["joins"]}
    return {"blocks": blocks, "roots": [n for n in range(len(blocks)) if n not in used]}
