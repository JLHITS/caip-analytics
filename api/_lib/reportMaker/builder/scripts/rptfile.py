"""Read and write SystmOne clinical report files (.rpt).

    import rptfile
    f = rptfile.load("some.rpt")
    for report in f.reports:
        print(report.title, len(report.criteria), len(report.joins))
    rptfile.save(f, "copy.rpt")          # same bytes as some.rpt

The layout was worked out from sample files alone; layout.md describes it and
says how sure we are of each field. Every field in the file is kept, including
the ones nobody understands yet (named unknown_... here), so that reading a file
and writing it back gives exactly the same bytes. Anything that does not fit
the layout raises RptError: nothing is skipped or guessed at.

Python 3.9+, standard library only.
"""
import struct
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import List, Optional

NONE = -1                          # how the file says "no value" in an 8-byte number
END_OF_TIME = 253402214400000      # 9999-12-31 00:00, the only end date seen so far

_MAGIC = b"\xac\xed\x00\x05"       # Java serialisation stream, version 5
_SHORT, _LONG = 0x77, 0x7A         # block with a 1-byte length, block with a 4-byte length
_BLOCK_MAX = 1024                  # Java never writes a longer block than this


class RptError(ValueError):
    """The bytes, or the values to be written, do not fit the .rpt layout."""


@dataclass
class Criterion:
    """One line of a report's own criteria, e.g. an age range or a code cluster."""
    row_id: int                    # unique to this row
    report_id: int                 # the report it belongs to
    version_id: int                # that report's version_id
    type_code: int                 # what is tested, e.g. 1501 current age
    operator: int                  # how it is compared, e.g. 4 between, 6 less than
    parameters: str                # values, "~" between them; meaning depends on type_code
    saved_at: int                  # date and time


@dataclass
class Join:
    """A link from this report to another one, e.g. IN, NOT IN or LATEST IN."""
    row_id: int
    report_id: int                 # the report that holds the join
    version_id: int                # that report's version_id
    joined_report_id: int          # the report it points at
    kind: int                      # 0 IN, 1 NOT IN, 2 OR IN, 4 LATEST IN, ...
    saved_at: int                  # date and time
    unknown_flag: bool = False
    date_operator: int = NONE      # joined report's date compared with this report's date
    offset_1: int = NONE           # how far apart, in offset_1_unit
    offset_2: int = NONE           # far end of a "between", in offset_2_unit
    minimum_matches: int = NONE    # "in at least this many of" (kind 7)
    offset_1_unit: int = 0         # 2 days, 4 years
    offset_2_unit: int = 0


@dataclass
class Report:
    unknown_a: int                 # the same in every report seen
    report_id: int
    title: str
    category: str                  # "category" or "category;sub-category"
    unknown_b: int                 # always NONE so far
    organisation_group_id: int     # NONE when not owned by a group
    end_date: int                  # always END_OF_TIME so far
    unknown_c: int                 # always NONE so far
    version_id: int
    saved_at: int                  # date and time
    saved_by_id: int
    unknown_flag: bool
    criteria: List[Criterion] = field(default_factory=list)
    joins: List[Join] = field(default_factory=list)


@dataclass
class RptFile:
    source_address: str            # looks like an IP address
    reports: List[Report] = field(default_factory=list)


def to_datetime(value: int) -> Optional[datetime]:
    """Turn a date field into a datetime with no time zone (see layout.md); None for no value."""
    return None if value == NONE else datetime(1970, 1, 1) + timedelta(milliseconds=value)


def from_datetime(value: Optional[datetime]) -> int:
    """The other way round. The datetime must have no time zone."""
    return NONE if value is None else (value - datetime(1970, 1, 1)) // timedelta(milliseconds=1)


# ---- text: Java's "modified UTF-8" ------------------------------------------------------------

def _encode_text(text: str) -> bytes:
    # Each UTF-16 unit is written by itself, and a NUL takes two bytes.
    units = struct.iter_unpack(">H", text.encode("utf-16-be", "surrogatepass"))
    return b"".join(b"\xc0\x80" if u == 0 else chr(u).encode("utf-8", "surrogatepass") for u, in units)


def _decode_text(raw: bytes) -> str:
    text = raw.replace(b"\xc0\x80", b"\x00").decode("utf-8", "surrogatepass")
    text = text.encode("utf-16-be", "surrogatepass").decode("utf-16-be", "surrogatepass")
    if _encode_text(text) != raw:
        raise ValueError("not in the form Java writes")
    return text


# ---- reading ----------------------------------------------------------------------------------

class _Reader:
    def __init__(self, data: bytes):
        self.data, self.pos = data, 0

    def take(self, size: int, what: str) -> bytes:
        chunk = self.data[self.pos:self.pos + size]
        if len(chunk) != size:
            raise RptError(f"file ends inside {what} (needs {size} bytes, {len(chunk)} left)")
        self.pos += size
        return chunk

    def number(self, code: str, what: str) -> int:
        return struct.unpack(">" + code, self.take(struct.calcsize(code), what))[0]

    def int64(self, what: str) -> int:
        return self.number("q", what)

    def int32(self, what: str) -> int:
        return self.number("i", what)

    def count(self, what: str) -> int:
        value = self.int32(what)
        if value < 0:
            raise RptError(f"{what} is negative ({value})")
        return value

    def flag(self, what: str) -> bool:
        value = self.number("B", what)
        if value > 1:
            raise RptError(f"{what} should be 0 or 1, not {value}")
        return bool(value)

    def text(self, what: str) -> str:
        raw = self.take(self.number("H", what + " length"), what)
        try:
            return _decode_text(raw)
        except ValueError as error:
            raise RptError(f"{what} is not valid text: {error}") from None


def _unwrap(data: bytes):
    """Strip the Java wrapper. Returns the joined-up contents and the size of each block."""
    outer = _Reader(data)
    if outer.take(4, "the file header") != _MAGIC:
        raise RptError("not an .rpt file: it does not start with AC ED 00 05")
    parts = []
    while outer.pos < len(data):
        tag = outer.number("B", "a block marker")
        if tag not in (_SHORT, _LONG):
            raise RptError(f"unexpected block marker {tag:#04x} at byte {outer.pos - 1}")
        size = outer.number("B" if tag == _SHORT else "i", "a block length")
        if (tag == _SHORT) != (size <= 255) or not 0 < size <= _BLOCK_MAX:
            raise RptError(f"unexpected block length {size} at byte {outer.pos}")
        parts.append(outer.take(size, "a block"))
    return b"".join(parts), [len(p) for p in parts]


def _read_criterion(r: _Reader) -> Criterion:
    return Criterion(
        row_id=r.int64("criterion id"),
        report_id=r.int64("criterion report id"),
        version_id=r.int64("criterion version id"),
        type_code=r.int64("criterion type"),
        operator=r.int64("criterion operator"),
        parameters=r.text("criterion parameters"),
        saved_at=r.int64("criterion date"),
    )


def _read_join(r: _Reader) -> Join:
    return Join(
        row_id=r.int64("join id"),
        report_id=r.int64("join report id"),
        version_id=r.int64("join version id"),
        joined_report_id=r.int64("joined report id"),
        kind=r.int64("join kind"),
        saved_at=r.int64("join date"),
        unknown_flag=r.flag("join flag"),
        date_operator=r.int64("join date operator"),
        offset_1=r.int64("join offset 1"),
        offset_2=r.int64("join offset 2"),
        minimum_matches=r.int64("join minimum matches"),
        offset_1_unit=r.int32("join offset 1 unit"),
        offset_2_unit=r.int32("join offset 2 unit"),
    )


def _read_report(r: _Reader) -> Report:
    return Report(
        unknown_a=r.int64("report unknown_a"),
        report_id=r.int64("report id"),
        title=r.text("report title"),
        category=r.text("report category"),
        unknown_b=r.int64("report unknown_b"),
        organisation_group_id=r.int64("report organisation group id"),
        end_date=r.int64("report end date"),
        unknown_c=r.int64("report unknown_c"),
        version_id=r.int64("report version id"),
        saved_at=r.int64("report date"),
        saved_by_id=r.int64("report saved-by id"),
        unknown_flag=r.flag("report flag"),
        criteria=[_read_criterion(r) for _ in range(r.count("number of criteria"))],
        joins=[_read_join(r) for _ in range(r.count("number of joins"))],
    )


def loads(data: bytes) -> RptFile:
    """Read a whole .rpt file from bytes."""
    contents, block_sizes = _unwrap(data)
    r = _Reader(contents)
    result = RptFile(source_address=r.text("source address"))
    ends = []
    for number in range(1, r.count("number of reports") + 1):
        try:
            result.reports.append(_read_report(r))
        except RptError as error:
            raise RptError(f"report {number}: {error}") from None
        ends.append(r.pos)
    if r.pos != len(contents):
        raise RptError(f"{len(contents) - r.pos} bytes left over after the last report")
    if block_sizes != _block_sizes(ends or [r.pos]):
        raise RptError("the blocks are not divided at the end of each report")
    return result


# ---- writing ----------------------------------------------------------------------------------

def _block_sizes(ends: List[int]) -> List[int]:
    """Each report closes its block; a long one is cut every 1024 bytes."""
    sizes, start = [], 0
    for end in ends:
        whole, rest = divmod(end - start, _BLOCK_MAX)
        sizes += [_BLOCK_MAX] * whole + ([rest] if rest else [])
        start = end
    return sizes


def _pack(code: str, *values: int) -> bytes:
    try:
        return struct.pack(">" + code, *values)
    except struct.error as error:
        raise RptError(f"cannot write {values}: {error}") from None


def _pack_text(text: str) -> bytes:
    raw = _encode_text(text)
    if len(raw) > 0xFFFF:
        raise RptError(f"text too long to write: {len(raw)} bytes, the most is 65535")
    return _pack("H", len(raw)) + raw


def _pack_criterion(c: Criterion) -> bytes:
    return (_pack("5q", c.row_id, c.report_id, c.version_id, c.type_code, c.operator)
            + _pack_text(c.parameters) + _pack("q", c.saved_at))


def _pack_join(j: Join) -> bytes:
    return _pack("6q?4q2i", j.row_id, j.report_id, j.version_id, j.joined_report_id, j.kind, j.saved_at,
                 j.unknown_flag, j.date_operator, j.offset_1, j.offset_2, j.minimum_matches,
                 j.offset_1_unit, j.offset_2_unit)


def _pack_report(p: Report) -> bytes:
    return b"".join([
        _pack("2q", p.unknown_a, p.report_id), _pack_text(p.title), _pack_text(p.category),
        _pack("7q?", p.unknown_b, p.organisation_group_id, p.end_date, p.unknown_c,
              p.version_id, p.saved_at, p.saved_by_id, p.unknown_flag),
        _pack("i", len(p.criteria)), *map(_pack_criterion, p.criteria),
        _pack("i", len(p.joins)), *map(_pack_join, p.joins),
    ])


def dumps(obj: RptFile) -> bytes:
    """Turn an RptFile back into the bytes of an .rpt file."""
    contents = bytearray(_pack_text(obj.source_address) + _pack("i", len(obj.reports)))
    ends = []
    for report in obj.reports:
        contents += _pack_report(report)
        ends.append(len(contents))
    out, pos = bytearray(_MAGIC), 0
    for size in _block_sizes(ends or [len(contents)]):
        out += _pack("BB", _SHORT, size) if size <= 255 else _pack("Bi", _LONG, size)
        out += contents[pos:pos + size]
        pos += size
    return bytes(out)


# ---- files ------------------------------------------------------------------------------------

def load(path) -> RptFile:
    with open(path, "rb") as stream:
        return loads(stream.read())


def save(obj: RptFile, path) -> None:
    data = dumps(obj)              # before opening, so a failure does not leave an empty file
    with open(path, "wb") as stream:
        stream.write(data)
