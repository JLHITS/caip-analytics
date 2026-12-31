"""Compare report definitions by linked structure. English is for diagnostics only."""
from collections import Counter
from graphlib import CycleError, TopologicalSorter
from typing import NamedTuple


class Comparison(NamedTuple):
    text: str
    matches: bool
    needs_review: bool


def _index(reports, label, issues):
    """IDs are local to one file. Use titles across files only after proving uniqueness."""
    ids, names, seen = {}, {}, set()
    if not reports:
        issues.append("MISSING   No reports in the " + label)
    for r in reports:
        title = r.title.strip().casefold()
        if not title or title in seen:
            issues.append(f"AMBIGUOUS {label} has an empty or repeated title: {r.title!r}")
        if r.report_id in ids:
            issues.append(f"AMBIGUOUS {label} has a repeated report ID")
        ids[r.report_id] = r.title
        names[r.title] = r
        seen.add(title)
        if any(x.report_id != r.report_id or x.version_id != r.version_id for x in r.criteria + r.joins):
            issues.append(f"DIFFERENT {r.title} has a row attached to a different report or version")
    graph = {r.report_id: [j.joined_report_id for j in r.joins] for r in reports}
    for parent, targets in graph.items():
        if any(target not in ids for target in targets):
            issues.append(f"MISSING   {ids[parent]} points outside this file")
    try:
        TopologicalSorter(graph).prepare()
    except CycleError:
        issues.append(f"DIFFERENT {label} contains a circular join")
    return ids, names


def structure_issues(file):
    issues = []
    _index(file.reports, "file", issues)
    return issues


def _edges(r, ids):
    # Compare the directed links including the side bearing each date operator.
    # The report ID is replaced by the name of its actual target in this file.
    return Counter((ids.get(j.joined_report_id), j.kind, j.date_operator,
                    j.offset_1, j.offset_1_unit, j.offset_2, j.offset_2_unit,
                    j.minimum_matches, j.unknown_flag) for j in r.joins)


def _conditions(r, skip):
    # Keep raw, typed settings. Even two dates which print the same may differ.
    return Counter((c.type_code, c.operator, c.parameters) for c in r.criteria if c.type_code != skip)


def compare_reports(plan, observed, *, group, manual, say, say_joins, subset=False):
    issues, notes, lines = [], [], []
    expected_ids, expected = _index(plan.reports, "plan", issues)
    actual_ids, actual = _index(observed.reports, "file", issues)
    extra = set(actual) - set(expected)
    if extra:
        msg = f"{len(extra)} extra report(s) in the file"
        if subset:
            lines.append(f"SUBSET    {msg} outside the requested set")
        else:
            issues.append("DIFFERENT " + msg)
    groups = set()
    for title, wanted in expected.items():
        got = actual.get(title)
        if got is None:
            issues.append("MISSING   " + title)
            continue
        if any(c.type_code in manual for c in wanted.criteria):
            issues.append("UNVERIFIED manual settings or unresolved codes in " + title)
            continue
        wants_group = any(c.type_code == group for c in wanted.criteria)
        if wants_group:
            selected = [c for c in got.criteria if c.type_code == 1723]
            if (len(selected) != 1 or selected[0].operator != 0
                    or not selected[0].parameters.isdecimal() or int(selected[0].parameters) <= 0):
                issues.append("DIFFERENT missing or invalid organisation group in " + title)
                continue
            groups.add(selected[0].parameters)
        c1 = _conditions(wanted, group)
        c2 = _conditions(got, 1723 if wants_group else None)
        j1, j2 = _edges(wanted, expected_ids), _edges(got, actual_ids)
        if c1 != c2 or j1 != j2:
            issues.append(f"DIFFERENT {title}")
            before = Counter([say(c) for c in wanted.criteria] + say_joins(wanted, expected_ids))
            after = Counter([say(c) for c in got.criteria] + say_joins(got, actual_ids))
            for side, diff in (("plan", before - after), ("file", after - before)):
                issues.extend(f"          the {side} says: {t}" for t in diff.elements())
            if before == after:
                kinds = sorted({key[0] for key in (c1 - c2) + (c2 - c1)})
                if kinds:
                    issues.append(f"          Internal settings differ for {kinds} despite identical wording. "
                                  "Inspect comparison, parameters and any moving-date anchors.")
                if j1 != j2:
                    issues.append("          Join settings differ despite identical wording.")
        elif (wanted.end_date, wanted.unknown_flag) != (got.end_date, got.unknown_flag):
            notes.append(f"UNVERIFIED end date or report flag differs in {title}")
        else:
            lines.append("MATCH     " + title)
    if len(groups) > 1:
        issues.append("DIFFERENT organisation groups across the linked reports")
    elif groups:
        notes.append("UNVERIFIED one consistent organisation group. Confirm its identity locally.")
    return Comparison("\n".join(issues + notes + lines), not issues, bool(notes))
