"""
Checks on the committed catalog. The weekly update runs these before it
publishes, so they decide whether a changed spreadsheet may go live.
"""

import json
import os
import re

import pytest

from tests.conftest import PROJECT_ROOT, read_data

LAYOUT_PATH = os.path.join(PROJECT_ROOT, "web", "src", "lib", "data", "compare-layout.json")
with open(LAYOUT_PATH, encoding="utf-8") as f:
    LAYOUT = json.load(f)


def _rows():
    for section in LAYOUT:
        for group in [section, *section.get("children", [])]:
            yield from group.get("rows", [])


def _resolve(specs, path):
    """The same loose key match the compare page uses: case and punctuation do not count."""
    node = specs
    for part in path.split("."):
        if not isinstance(node, dict):
            return ""
        wanted = re.sub(r"[^a-z0-9]", "", part.lower())
        node = next((v for k, v in node.items() if re.sub(r"[^a-z0-9]", "", k.lower()) == wanted), "")
    return "" if isinstance(node, dict) else str(node).strip()


def _filled(boards, field):
    return sum(b["typed"].get(field) not in (None, "", "-") for b in boards) / len(boards)


def test_the_catalog_has_not_shrunk(boards):
    assert len(boards) > 650


def test_every_board_has_an_identity(boards):
    for board in boards:
        assert all(board[key] for key in ("id", "brand", "model", "chipset", "form_factor")), board["id"]


@pytest.mark.parametrize(
    "field, share",
    [
        ("vrm_phases", 0.98), ("pcie_x16_lanes", 0.98), ("m2_total", 0.98), ("lan_controllers", 0.98),
        ("audio_codec", 0.95), ("fan_headers", 0.95), ("usb_total", 0.95), ("ram_slots", 0.98),
        ("wireless", 0.95), ("price_usd", 0.7),
    ],
)
def test_key_columns_are_filled(boards, field, share):
    """A moved or renamed column shows up as a field that is suddenly empty."""
    assert _filled(boards, field) >= share


@pytest.mark.parametrize("row", [r for r in _rows() if r.get("path")], ids=lambda r: r["path"])
def test_every_compare_row_has_data(row, boards):
    assert any(_resolve(b["specs"], row["path"]) for b in boards)


def test_every_photo_exists(boards):
    static = os.path.join(PROJECT_ROOT, "web", "static")
    for board in boards:
        for key in ("board_image", "board_image_thumb", "rear_io_image"):
            url = board["typed"].get(key) or ""
            if url.startswith("/"):
                assert os.path.exists(os.path.join(static, url.lstrip("/"))), url


def test_added_columns_can_be_picked():
    keys = [c["key"] for c in read_data("features.json")]
    assert len(keys) >= 65
    assert "Power|VRM configuration|Phase config" in keys
    assert not any(k.startswith("Lane sharing indicators") for k in keys)
