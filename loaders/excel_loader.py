"""
Main Excel data loading orchestration for AM5 motherboards.

This module coordinates the entire data loading pipeline:
    1. Load Excel workbook
    2. For each sheet: detect headers, parse data, unflatten records
    3. Build canonical header tree structure
    4. Return (motherboards, structure) for database insertion

Functions:
    load_data: Main entry point for loading all motherboard data
"""

import hashlib
import io
import json
import os
import openpyxl
from PIL import Image
import warnings
import re

from .config import BRAND_SPELLING, EXCEL_FILE, SHEETS_TO_LOAD, SKIP_HEADER_PATTERNS
from .ids import make_mobo_id, assert_unique_ids
from .header_parser import (
    find_leaf_header_row,
    determine_header_range,
    parse_multi_level_headers
)
from .data_transformer import (
    unflatten_record,
    build_header_tree,
    clean_record_values,
    calculate_lan_score,
    extract_scorecard
)

# Suppress openpyxl warnings about styles/formatting (we only read data values)
warnings.filterwarnings('ignore', category=UserWarning, module='openpyxl')


def load_data():
    """
    Load and parse AM5 motherboard data from Excel file.
    
    Reads the Excel file specified in config, parses complex multi-level headers,
    extracts data rows, and transforms everything into hierarchical JSON structures.
    
    Returns:
        tuple: (motherboards, header_tree)
            motherboards: List of dicts, each containing:
                - id: Unique identifier (sheet_idx_model)
                - brand: Manufacturer name
                - model: Motherboard model name
                - chipset: Chipset name (X870E, B650, etc.)
                - specs: Nested dict with all specifications
            
            header_tree: Nested list/dict structure representing the header hierarchy,
                        used for UI rendering and navigation
                        
    Examples:
        >>> mobos, structure = load_data()
        >>> len(mobos)
        150  # Approximate, depends on Excel file
        >>> mobos[0]['brand']
        'ASUS'
        >>> mobos[0]['specs']['General']['Audio']['Codec']
        'ALC4080'
    """
    all_mobos = []
    final_header_tree = []
    structure_built = False
    
    try:
        print(f"Loading Excel file: {EXCEL_FILE}...")
        # rich_text=True allows reading partially bolded cells as CellRichText objects
        wb = openpyxl.load_workbook(EXCEL_FILE, data_only=True, rich_text=True)
        
        # Process each sheet
        for sheet_name in SHEETS_TO_LOAD:
            if sheet_name not in wb.sheetnames:
                print(f"  Warning: Sheet '{sheet_name}' not found, skipping")
                continue
            
            print(f"Processing sheet: {sheet_name}")
            ws = wb[sheet_name]
            
            # Step 1: Find leaf header row (contains "Brand" and "Model")
            leaf_row = find_leaf_header_row(ws)
            if leaf_row == -1:
                print(f"  Warning: Could not find header row in '{sheet_name}', skipping")
                continue
            
            # Step 2: Determine full header range
            start_row, end_row = determine_header_range(ws, leaf_row)
            print(f"  Header block: Rows {start_row}-{end_row} (leaf at {leaf_row})")
            
            # Step 3: Parse headers into column info
            sheet_cols = parse_multi_level_headers(ws, start_row, end_row)
            
            # Filter out junk columns
            valid_cols = [
                col for col in sheet_cols
                if not any(skip.lower() in col['key'].lower() for skip in SKIP_HEADER_PATTERNS)
            ]
            
            # Validation Gate: Ensure headers conform to Column Registry
            from .validator import validate_sheet_headers, parse_and_validate_record
            validate_sheet_headers(sheet_name, valid_cols)
            
            # Step 4: Build header tree (once, from first sheet)
            if not structure_built:
                final_header_tree = build_header_tree(valid_cols)
                structure_built = True
            
            # Step 5: Load data rows using openpyxl (to capture comments)
            data_start_row = end_row + 1  # Start reading data after header
            records = []
            
            # Read rows directly from worksheet
            for row_idx in range(data_start_row, ws.max_row + 1):
                record = {}
                has_model = False
                
                # Read each column's value and comment
                for col_info in valid_cols:
                    col_idx = col_info['col_idx'] + 1  # openpyxl uses 1-indexed columns
                    cell = ws.cell(row=row_idx, column=col_idx)
                    
                    # Get cell value
                    value = cell.value
                    key = col_info['key']
                    
                    # Handle Hyperlinks
                    hyperlink_target = None
                    if cell.hyperlink:
                        hyperlink_target = cell.hyperlink.target
                    
                    # Handle RichText / partially bolded cells
                    if hasattr(value, '__iter__') and not isinstance(value, (str, bytes)):
                        full_str = ""
                        html_str = ""
                        has_any_bold = False
                        for part in value:
                            text_part = ""
                            is_part_bold = False
                            if isinstance(part, str):
                                text_part = part
                            elif hasattr(part, 'text'):
                                text_part = part.text
                                font_part = getattr(part, 'font', None)
                                is_part_bold = font_part.bold if font_part else False
                            
                            full_str += text_part
                            if is_part_bold:
                                # Separate trailing punctuation/whitespace from bold tag
                                match = re.match(r'^(.*?)(\s*,?\s*)$', text_part)
                                if match:
                                    main_text, suffix = match.groups()
                                    if main_text:
                                        html_str += f"<b>{main_text}</b>"
                                    html_str += suffix
                                else:
                                    html_str += f"<b>{text_part}</b>"
                                has_any_bold = True
                            else:
                                html_str += text_part
                                
                        record[key] = full_str
                        record[f"{key}_html"] = html_str
                        if has_any_bold:
                            record[f"{key}_bold"] = True
                    else:
                        record[key] = value
                        if cell.font and cell.font.bold:
                            record[f"{key}_bold"] = True
                    
                    # If value is generic "LINK" etc and we have a hyperlink, use that
                    str_val = str(record[key]).strip().upper()
                    if hyperlink_target and (not record[key] or str_val in ["LINK", "GO", "HERE", "WEBSITE"]):
                        record[key] = hyperlink_target
                    # Special check for Website key specifically
                    if "Website" in key and hyperlink_target:
                         record[key] = hyperlink_target

                    
                    # Check if this is the Model column and has a value
                    if key == 'Model' and record[key] and str(record[key]).strip():
                        has_model = True
                    
                    # Extract comment if present
                    if cell.comment:
                        try:
                            comment_text = cell.comment.text
                            if comment_text:
                                comment_text = comment_text.strip()
                                record[f"{key}_comment"] = comment_text
                        except Exception:
                            pass
                
                # Only add record if it has a Model (skip empty rows)
                if has_model:
                    # Store row index for image mapping
                    record['_row_idx'] = row_idx
                    records.append(record)
            
            # Ids are computed once here and reused by both the image
            # extractor and the record loop below. Deriving them twice is how
            # the two previously drifted: the image filename stripped invalid
            # characters that the record id kept, so a board whose model
            # contained one would look for an image that was never written.
            record_ids = [
                make_mobo_id(r.get('Brand'), r.get('Model')) for r in records
            ]

            # Step 5a: Extract Images
            # Map images to records based on row index and known 'Rear I/O Image' column
            ids_by_row = {
                r['_row_idx']: rid for r, rid in zip(records, record_ids)
            }
            process_sheet_images(ws, records, valid_cols, sheet_name, ids_by_row)

            
            # Step 6: Process each motherboard record
            
            for idx, record in enumerate(records):
                # Clean all values (strip, remove newlines, etc.)
                clean_record = clean_record_values(record)
                
                # Extract identity fields
                brand = clean_record.get('Brand', '')
                brand = clean_record['Brand'] = BRAND_SPELLING.get(brand, brand)
                model = clean_record.get('Model', '')
                chipset = clean_record.get('Chipset', '')
                
                # Extract Form Factor
                form_factor = ""
                for k, v in clean_record.items():
                    if k.lower().endswith('|form factor'):
                        form_factor = v
                        break
                if not form_factor:
                     # Fallback for sheets where it might not be nested or named differently
                     for k, v in clean_record.items():
                         if "form factor" in k.lower():
                             form_factor = v
                             break
                
                # Content-based id, computed once above -- see loaders/ids.py
                unique_id = record_ids[idx]
                
                # Validation Gate: Parse and validate typed specifications
                typed_record = parse_and_validate_record(clean_record, sheet_name, record['_row_idx'])
                typed_record['id'] = unique_id

                # Unflatten into hierarchical structure
                nested_specs = unflatten_record(clean_record)
                nested_specs['_typed'] = typed_record

                # Look for a photo of the board
                from .config import BOARD_IMAGE_DIR
                board_img_dir = os.environ.get("MOBO_BOARD_IMAGE_DIR", BOARD_IMAGE_DIR)
                board_img_file = f"{unique_id}_board.webp"

                if os.path.exists(os.path.join(board_img_dir, board_img_file)):
                    board_img_url = f"/img/boards/{board_img_file}"
                    board_thumb_url = f"/img/boards/{unique_id}_board_thumb.webp"

                    typed_record['board_image'] = board_img_url
                    typed_record['board_image_thumb'] = board_thumb_url
                    if 'General' not in nested_specs or not isinstance(nested_specs['General'], dict):
                        nested_specs['General'] = {}
                    nested_specs['General']['Board Image'] = board_img_url
                    nested_specs['General']['Board Image Thumb'] = board_thumb_url
                
                # Calculate and inject LAN Score (server-side)
                # Find "LAN Controller" value. Path: Networking -> LAN Controller
                # Since keys vary, we check the flat record first or navigate nested.
                # Flat record keys are like "Networking|LAN Controller"
                
                lan_text = ""
                # Try to find LAN/Ethernet key in flat dict
                # Key is usually "General|Networking|Ethernet|LAN" or contains "LAN"
                for k, v in clean_record.items():
                    if "Networking" in k and ("LAN" in k or "Ethernet" in k):
                        lan_text = v
                        break
                
                # Load lookup (cached)
                lan_lookup = load_lan_lookup()
                
                # NORMALIZE and Store Canonical IDs
                # calculate_lan_score now internally calls normalize, but we want to store the IDs too.
                from .data_transformer import normalize_lan_controller
                canonical_controllers = normalize_lan_controller(lan_text, list(lan_lookup.keys()))
                
                # Score is sum of speeds of these controllers
                lan_score = sum(lan_lookup.get(c, 0) for c in canonical_controllers)
                
                # Inject into nested specs
                nested_specs['_lan_score'] = lan_score
                nested_specs['_lan_ids'] = canonical_controllers # Store logical IDs for DB/UI
                
                # Extract Scorecard Data
                scorecard = extract_scorecard(clean_record)
                
                # Inject LAN Badges (Consistency with Frontend)
                from .data_transformer import inject_scorecard_lan_badges
                inject_scorecard_lan_badges(scorecard, canonical_controllers, lan_lookup)
                
                nested_specs['_scorecard'] = scorecard
                
                # Create motherboard record
                mobo_record = {
                    'id': unique_id,
                    'brand': brand,
                    'model': model,
                    'chipset': chipset,
                    'form_factor': form_factor,
                    'specs': nested_specs,
                    'typed': typed_record,
                }
                
                all_mobos.append(mobo_record)
            
            print(f"  Loaded {len(records)} motherboards from '{sheet_name}'")
    
    except Exception as e:
        print(f"Error loading data: {e}")
        import traceback
        traceback.print_exc()
        return [], []
    
    # Ids are the database key, the compare URL and the image filename, so a
    # collision must stop the build rather than silently drop a board.
    assert_unique_ids(all_mobos)

    print(f"\nTotal motherboards loaded: {len(all_mobos)}")
    return all_mobos, final_header_tree


from functools import lru_cache

@lru_cache(maxsize=1)
def load_lan_lookup():
    """
    Load LAN Controller speed mapping from the 'About' sheet.
    Range F8:G20.
    Returns: dict { 'normalized_name': speed_in_mbps }
    """
    print("Loading LAN lookup (uncached)...")
    try:
        wb = openpyxl.load_workbook(EXCEL_FILE, data_only=True)
        if "About" not in wb.sheetnames:
            print("Warning: 'About' sheet for LAN lookup not found.")
            return {}
        
        ws = wb["About"]
        lookup = {}
        
        # Rows 8 to 20 approx, but let's go until empty
        # F is col 6, G is col 7
        for row in range(8, 25): # Safety buffer
            name_cell = ws.cell(row=row, column=6)
            speed_cell = ws.cell(row=row, column=7)
            
            name = name_cell.value
            speed_str = speed_cell.value
            
            if not name:
                continue
                
            name = str(name).strip()
            if not speed_str:
                continue
                
            speed_str = str(speed_str).upper()
            
            # Parse speed
            # "Double 25G" -> 50000
            # "2.5G" -> 2500
            # "1G" -> 1000
            
            multiplier = 1
            if "DOUBLE" in speed_str or "DUAL" in speed_str:
                multiplier = 2
            
            base_speed = 0
            if "25G" in speed_str:
                base_speed = 25000
            elif "10G" in speed_str:
                base_speed = 10000
            elif "2.5G" in speed_str:
                base_speed = 2500
            elif "5G" in speed_str:
                base_speed = 5000
            elif "1G" in speed_str:
                base_speed = 1000
            
            total_speed = base_speed * multiplier
            
            if total_speed > 0:
                lookup[name] = total_speed
                
        return lookup
        
    except Exception as e:
        print(f"Error loading LAN lookup: {e}")
        return {}


def _save_io_photo(source: bytes, unique_id: str, output_dir: str, hashes: dict) -> None:
    """Write the photo and its thumbnail as WebP, unless this exact photo is already there."""
    full = os.path.join(output_dir, f"{unique_id}_io.webp")
    thumb = os.path.join(output_dir, f"{unique_id}_io_thumb.webp")
    digest = hashlib.sha1(source).hexdigest()
    if hashes.get(unique_id) == digest and os.path.exists(full) and os.path.exists(thumb):
        return

    with Image.open(io.BytesIO(source)) as photo:
        image = photo if photo.mode in ("RGB", "RGBA") else photo.convert("RGBA")
        for path, size in ((full, 1600), (thumb, 200)):
            copy = image.copy()
            copy.thumbnail((size, size), Image.Resampling.LANCZOS)
            copy.save(path, "WEBP", quality=85)
    hashes[unique_id] = digest


def process_sheet_images(worksheet, records, cols_info, sheet_name, ids_by_row):
    """
    Save the photos in the Rear I/O column and put their URLs on the records.

    hashes.json remembers which photo each file came from, so a rebuild leaves
    unchanged files alone and the weekly update only commits real changes.
    """
    from loaders.config import IO_IMAGE_DIR

    column = next((c for c in cols_info if 'Rear I/O Image' in c['key']), None)
    if column is None or not hasattr(worksheet, '_images'):
        return

    os.makedirs(IO_IMAGE_DIR, exist_ok=True)
    hashes_path = os.path.join(IO_IMAGE_DIR, "hashes.json")
    hashes = {}
    if os.path.exists(hashes_path):
        with open(hashes_path, encoding="utf-8") as f:
            hashes = json.load(f)

    records_by_row = {r['_row_idx']: r for r in records}
    for image in worksheet._images:
        start = getattr(image.anchor, '_from', None)
        # Anchors count from 0, record rows from 1
        if start is None or start.col != column['col_idx'] or start.row + 1 not in records_by_row:
            continue
        record = records_by_row[start.row + 1]
        unique_id = ids_by_row[start.row + 1]
        try:
            _save_io_photo(image.ref.getvalue(), unique_id, IO_IMAGE_DIR, hashes)
        except Exception as error:
            print(f"    Could not save the rear I/O photo of {unique_id}: {error}")
            continue
        record[column['key']] = f"/img/io/{unique_id}_io.webp"
        record[f"{column['key']} Thumb"] = f"/img/io/{unique_id}_io_thumb.webp"

    with open(hashes_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(dict(sorted(hashes.items())), f, indent=0)
        f.write("\n")
