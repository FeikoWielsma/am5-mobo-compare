import io
import json
from types import SimpleNamespace

from PIL import Image

from loaders.excel_loader import process_sheet_images

COLUMN = {"col_idx": 0, "key": "Rear I/O Image"}


def _sheet(color, size=(2000, 500)):
    source = io.BytesIO()
    Image.new("RGB", size, color).save(source, "PNG")
    start = SimpleNamespace(col=0, row=1)
    return SimpleNamespace(_images=[SimpleNamespace(anchor=SimpleNamespace(_from=start), ref=source)])


def _extract(sheet):
    record = {"_row_idx": 2}
    process_sheet_images(sheet, [record], [COLUMN], "Sheet", {2: "MSI_Board"})
    return record


def test_photos_become_webp_with_a_thumbnail(tmp_path, monkeypatch):
    monkeypatch.setattr("loaders.config.IO_IMAGE_DIR", str(tmp_path))
    record = _extract(_sheet("red"))

    assert record["Rear I/O Image"] == "/img/io/MSI_Board_io.webp"
    assert record["Rear I/O Image Thumb"] == "/img/io/MSI_Board_io_thumb.webp"
    assert Image.open(tmp_path / "MSI_Board_io.webp").size == (1600, 400)
    assert Image.open(tmp_path / "MSI_Board_io_thumb.webp").size == (200, 50)


def test_only_changed_photos_are_rewritten(tmp_path, monkeypatch):
    monkeypatch.setattr("loaders.config.IO_IMAGE_DIR", str(tmp_path))
    _extract(_sheet("red"))
    photo = tmp_path / "MSI_Board_io.webp"
    photo.write_bytes(b"untouched")

    _extract(_sheet("red"))
    assert photo.read_bytes() == b"untouched"

    _extract(_sheet("blue"))
    assert photo.read_bytes() != b"untouched"
    assert list(json.loads((tmp_path / "hashes.json").read_text())) == ["MSI_Board"]
