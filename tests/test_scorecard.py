from loaders.data_transformer import extract_scorecard


def test_cell_comments_do_not_overwrite_values():
    scorecard = extract_scorecard({
        "Internal headers & features|USB/Thunderbolt|USB-C header": "1*20g",
        "Internal headers & features|USB/Thunderbolt|USB-C header_comment": "Supports 27W fast charging",
        "Internal headers & features|Fans and RGB|Fan/pump headers": "8",
        "Internal headers & features|Fans and RGB|Fan/pump headers_comment": "Two on a hub",
        "Rear I/O|USB|Type C|3.2G2x2 (20Gbps)": "1",
        "Rear I/O|USB|Type C|3.2G2x2 (20Gbps)_comment": "Supports 30W PD",
    })
    assert scorecard["usbc_header"] == "1*20g"
    assert scorecard["fan_count"] == 8
    assert scorecard["usb_details"]["type_c"]["3.2_20g"] == 1


def test_comments_used_as_notes_are_kept():
    scorecard = extract_scorecard({
        "Power|VRM|Phase config": "2x7+2+1",
        "Power|VRM|Phase config_comment": "Teamed",
    })
    assert scorecard["vrm_text"] == "2x7+2+1"
    assert scorecard["vrm_note"] == "Teamed"


def test_split_and_annotated_counts():
    scorecard = extract_scorecard({
        "Internal headers & features|Fans and RGB|Fan/pump headers": "3+8",
        "Internal headers & features|Fans and RGB|4-pin  RGB 12V": "1 (NZXT)",
    })
    assert scorecard["fan_count"] == 11
    assert scorecard["rgb_count"] == 1
