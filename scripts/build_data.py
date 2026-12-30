"""
Turn the spreadsheet into the files the site reads: web/static/data/*.json and
the rear I/O photos in web/static/img/io.

Run scripts/fetch_sheet.py first to download the spreadsheet.
"""

from __future__ import annotations

import json
import os
import sys

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from loaders.change_report import generate_change_report
from loaders.config import DATA_DIR, EXCEL_FILE
from loaders.data_transformer import drop_fixed_columns
from loaders.excel_loader import load_data
from loaders.validator import validate_records_integrity


def collect_columns(nodes: list[dict], path: tuple[str, ...] = ()) -> list[dict]:
    """The columns a visitor can add to the catalog, flattened from the header tree."""
    columns = []
    for node in nodes:
        here = path + (node.get("name", ""),)
        if node.get("children"):
            columns.extend(collect_columns(node["children"], here))
        elif "key" in node:
            columns.append({
                "key": node["key"],
                "name": here[-1],
                "category": " > ".join(path),
                "full_label": " > ".join(here),
            })
    return columns


def write_json(path: str, value, **options) -> None:
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(value, f, ensure_ascii=False, **options)
        f.write("\n")


def build_data(output_dir: str = DATA_DIR, excel_path: str = EXCEL_FILE) -> tuple[list[dict], dict]:
    """Build the data files. Returns the boards and the change report."""
    os.makedirs(output_dir, exist_ok=True)
    boards_path = os.path.join(output_dir, "boards.json")
    meta_path = os.path.join(output_dir, "build-meta.json")

    boards, header_tree = load_data()
    if not boards:
        raise RuntimeError("No boards found in the spreadsheet. Run scripts/fetch_sheet.py to download it again.")
    validate_records_integrity(boards)

    # `specs._typed` duplicates `typed`; the site only reads the latter.
    boards = [{**b, "specs": {k: v for k, v in b["specs"].items() if k != "_typed"}} for b in boards]

    report = generate_change_report(boards, previous_boards_path=boards_path, excel_path=excel_path)
    stats = report["stats"]
    changed = any(stats.values()) or not os.path.exists(meta_path)
    if changed:
        write_json(meta_path, report, separators=(",", ":"))

    structure = drop_fixed_columns(header_tree)
    # One board per line keeps the weekly diffs readable.
    with open(boards_path, "w", encoding="utf-8", newline="\n") as f:
        lines = (json.dumps(b, ensure_ascii=False, separators=(",", ":")) for b in boards)
        f.write("[\n" + ",\n".join(lines) + "\n]\n")
    write_json(os.path.join(output_dir, "structure.json"), structure, indent=1)
    write_json(os.path.join(output_dir, "features.json"), collect_columns(structure), indent=1)

    print(
        f"{len(boards)} boards: {stats['added_count']} added, "
        f"{stats['modified_count']} changed, {stats['removed_count']} removed"
    )
    return boards, report


if __name__ == "__main__":
    build_data()
