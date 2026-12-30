"""Shared fixtures. The tests read the committed data, so they need no spreadsheet."""

import json
import os
import sys
import tempfile

import pytest

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, PROJECT_ROOT)

# Photo extraction is a side effect of load_data(). Set this before anything
# imports loaders.config, so a test never writes into the served photos.
os.environ.setdefault("MOBO_IO_IMAGE_DIR", os.path.join(tempfile.gettempdir(), "am5_test_io_images"))


def read_data(name):
    with open(os.path.join(PROJECT_ROOT, "web", "static", "data", name), encoding="utf-8") as f:
        return json.load(f)


@pytest.fixture(scope="session")
def boards():
    """The committed catalog. Read-only: every test shares it."""
    return read_data("boards.json")
