"""
Browser checks on the built site. Build it first (cd web && pnpm run build), then:
    uv run pytest -m browser
"""

import os
import re
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import pytest

from tests.conftest import PROJECT_ROOT

pytestmark = pytest.mark.browser

BUILD = os.path.join(PROJECT_ROOT, "web", "build")
THREE = "/compare?ids=MSI_MAG_X870_TOMAHAWK_WIFI,MSI_MAG_B850_TOMAHAWK_MAX_WIFI,MSI_MEG_X870E_GODLIKE_X_EDITION"


class SiteHandler(SimpleHTTPRequestHandler):
    """Same lookup order as the Caddyfile: the file, then its .html, then the app."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BUILD, **kwargs)

    def send_head(self):
        path = self.translate_path(self.path)
        if not os.path.isfile(path):
            self.path = self.path.split("?")[0] + ".html" if os.path.isfile(path + ".html") else "/index.html"
        return super().send_head()

    def log_message(self, *args):
        pass


@pytest.fixture(scope="session")
def base_url():
    assert os.path.exists(os.path.join(BUILD, "index.html")), "build the site first: cd web && pnpm run build"
    server = ThreadingHTTPServer(("127.0.0.1", 0), SiteHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


@pytest.fixture(scope="session")
def browser_context_args(browser_context_args):
    return {**browser_context_args, "viewport": {"width": 1440, "height": 900}, "service_workers": "block"}


@pytest.fixture(autouse=True)
def no_script_errors(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    yield
    assert errors == []


def home(page, path="/"):
    page.goto(path)
    page.wait_for_selector(".board-row")
    page.evaluate("document.fonts.ready.then(() => 1)")


def compare(page, path=THREE):
    page.goto(path)
    page.wait_for_selector(".board-name")


def count(page):
    page.wait_for_timeout(150)
    return int(re.search(r"(\d+) of \d+ Boards", page.inner_text("body")).group(1))


def test_every_header_filter_opens_and_filters(page):
    home(page)
    buttons = page.locator(".filter-row .filter-dropdown-wrapper > button")
    assert buttons.count() == 7
    for i in range(buttons.count()):
        home(page)
        buttons.nth(i).click()
        option = page.locator(".filter-option-item").first
        expected = int(option.locator(".badge").inner_text())
        option.click()
        page.get_by_role("button", name="Done").click()
        assert count(page) == expected


@pytest.mark.parametrize("query", ["price<350", "m2>=4", "wifi:7", "brand:asrock", "has:usb4", "x870e taichi"])
def test_search(page, boards, query):
    home(page)
    page.get_by_label("Search boards").fill(query)
    assert 0 < count(page) < len(boards)


def test_unknown_search_terms_are_pointed_out(page, boards):
    home(page)
    page.get_by_label("Search boards").fill("has:rainbow")
    assert count(page) == len(boards)
    assert "Ignored" in page.inner_text("body")


def test_back_returns_to_the_filtered_catalog(page):
    home(page)
    page.get_by_role("button", name="USB4").first.click()
    filtered = count(page)
    page.locator(".board-row input").nth(0).click()
    page.locator(".board-row input").nth(1).click()
    page.get_by_role("link", name=re.compile("Compare")).first.click()
    page.wait_for_selector(".board-name")
    page.get_by_label(re.compile("^Remove ")).first.click()
    page.go_back()
    page.wait_for_selector(".filter-row")
    assert count(page) == filtered


def test_a_shared_view_restores_filters_ranges_and_columns(page):
    home(page)
    page.get_by_role("button", name="More filters").click()
    page.get_by_label("Price (USD) minimum").fill("200")
    page.get_by_label("Price (USD) maximum").press_sequentially("350")
    page.locator(".filter-row .filter-dropdown-wrapper > button").nth(5).click()
    page.locator(".filter-option-item", has_text="ALC4080").first.click()
    page.get_by_role("button", name="Done").click()
    page.get_by_label("Remove column").first.click()
    expected, url = count(page), page.url
    page.goto("about:blank")
    home(page, url)
    assert count(page) == expected > 0
    assert page.get_by_label("Remove column").count() == 3


@pytest.mark.parametrize("old, new", [("/?white=1", "White or silver"), ("/?black=1", "All black")])
def test_old_color_links_still_work(page, boards, old, new):
    home(page, old)
    assert 0 < count(page) < len(boards)
    assert page.get_by_role("button", name=new).count() == 1


def test_selection_stops_at_ten(page):
    home(page)
    page.on("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Select first 10").click()
    extra = page.locator(".board-row input").nth(11)
    extra.click()
    assert not extra.is_checked()


def test_replacing_and_sorting_a_column(page):
    home(page)
    page.get_by_label("Replace column 'Total M.2'").click()
    dialog = page.get_by_role("dialog")
    dialog.locator("input[type=search]").fill("Release")
    dialog.get_by_text("Release", exact=True).first.click()
    header = page.locator("thead")
    header.get_by_text("Release").wait_for()
    assert "Total M.2" not in header.inner_text()


def test_header_specs_can_be_added(page):
    home(page)
    page.get_by_role("button", name="Add Column").first.click()
    dialog = page.get_by_role("dialog")
    for name in ("USB-C header", "COM Header", "TB header"):
        dialog.locator("input[type=search]").fill(name)
        assert dialog.get_by_text(name).count() > 0


def test_someone_elses_link_keeps_your_own_selection(page):
    home(page)
    page.evaluate("localStorage.setItem('am5_compare_ids', '[\"ASRock_X870E_Taichi\"]')")
    compare(page)
    page.get_by_label(re.compile("right$")).first.click()
    assert page.evaluate("localStorage.getItem('am5_compare_ids')") == '["ASRock_X870E_Taichi"]'


def test_renamed_and_unknown_ids_in_a_link(page):
    compare(page, "/compare?ids=ASUS_PRIME_B840M-K,NOPE,Gigabyte_B850M_FORCE_rev_1.0")
    assert page.locator(".board-name").count() == 2
    page.goto("/board/ASUS_PRIME_B840M-K")
    assert "B840M-K" in page.inner_text("h1")


def test_escape_closes_only_the_top_dialog(page):
    home(page)
    page.locator(".board-row a.fw-bold").nth(3).click()
    drawer = page.locator(".drawer")
    page.locator(".drawer img").first.click()
    page.locator(".viewer").wait_for()
    page.keyboard.press("Escape")
    page.locator(".viewer").wait_for(state="detached")
    assert drawer.count() == 1
    for _ in range(30):
        page.keyboard.press("Tab")
    assert page.evaluate("document.querySelector('.drawer').contains(document.activeElement)")
    page.keyboard.press("Escape")
    drawer.wait_for(state="detached")


def test_compare_names_stay_visible(page):
    compare(page)
    page.wait_for_timeout(300)
    page.locator(".compare-table-container").evaluate("e => { e.scrollIntoView(); e.scrollTop = 1200 }")
    page.wait_for_timeout(200)
    assert 0 <= page.locator(".board-name").first.bounding_box()["y"] < 60


def test_compare_lists_each_spec_once(page):
    compare(page)
    labels = [t.strip() for t in page.locator("td.row-label").all_inner_texts()]
    assert len(labels) == len(set(labels))
    assert {"LAN Controller", "Wireless", "VRM"} <= set(labels)


def test_exports(page):
    compare(page)
    page.get_by_role("button", name="Export").click()
    dialog = page.get_by_role("dialog")
    markdown = dialog.locator("textarea").input_value()
    assert markdown.count("| LAN Controller |") == markdown.count("| MSRP |") == 1
    dialog.get_by_text("Image Card").click()
    with page.expect_download():
        dialog.get_by_role("button", name=re.compile("Download")).first.click()
    dialog.get_by_text("Share URL").click()
    assert dialog.locator("input").first.input_value() == page.url


def test_a_failed_load_offers_a_retry(page):
    page.route("**/data/boards.json", lambda route: route.fulfill(status=503, body="x"))
    page.goto("/")
    page.get_by_role("button", name="Try again").wait_for()


def test_the_catalog_loads_only_thumbnails(page):
    urls = []
    page.on("request", lambda r: urls.append(r.url))
    home(page)
    page.wait_for_timeout(500)
    photos = [u for u in urls if "/img/io/" in u]
    assert photos and all(u.endswith("_thumb.webp") for u in photos)


def test_default_columns_fit_a_small_laptop(page):
    page.set_viewport_size({"width": 1280, "height": 800})
    home(page)
    assert page.evaluate("document.querySelector('#moboTable').getBoundingClientRect().right") <= 1280


def test_phone(page):
    page.set_viewport_size({"width": 390, "height": 844})
    home(page)
    page.get_by_role("button", name="More filters").click()
    page.locator(".card .filter-dropdown-wrapper > button").first.click()
    page.locator(".card .filter-option-item", has_text="X870E").first.click()
    page.get_by_role("button", name="Done").click()
    before = count(page)
    page.locator(".dropdown-toggle").click()
    page.locator(".color-menu .dropdown-item", has_text="All black").click()
    assert 0 < count(page) < before
    assert page.evaluate("document.documentElement.scrollWidth") <= 390


def test_every_page_has_its_own_title(page):
    home(page)
    titles = [page.title()]
    page.goto("/board/MSI_MAG_X870_TOMAHAWK_WIFI")
    page.wait_for_selector("h1")
    titles.append(page.title())
    compare(page)
    titles.append(page.title())
    assert titles[1].startswith("MSI MAG X870 TOMAHAWK WIFI")
    assert len(set(titles)) == 3


def test_link_previews(boards):
    board = next(b for b in boards if b["id"] == "MSI_MAG_X870_TOMAHAWK_WIFI")
    with open(os.path.join(BUILD, "board", f"{board['id']}.html"), encoding="utf-8") as f:
        html = f.read()
    assert '<meta property="og:title" content="MSI MAG X870 TOMAHAWK WIFI">' in html
    image = re.search(r'og:image" content="https?://[^/]+(/[^"]+)"', html).group(1)
    assert os.path.exists(BUILD + image)
    assert len(os.listdir(os.path.join(BUILD, "board"))) == len(boards)
