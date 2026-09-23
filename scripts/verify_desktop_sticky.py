from playwright.sync_api import sync_playwright


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1091, "height": 944})
    page.goto("http://127.0.0.1:5173/", wait_until="networkidle")
    checkboxes = page.locator(".board-row input[type='checkbox']")
    for index in range(3):
        checkboxes.nth(index).check()
    page.evaluate("window.scrollTo(0, 21000)")
    page.wait_for_timeout(150)
    result = page.evaluate("""() => {
      const toolbar = document.querySelector('.sticky-toolbar');
      const compare = toolbar?.querySelector('a[href^="/compare?ids="]');
      const rect = toolbar?.getBoundingClientRect();
      return {
        scrollY: window.scrollY,
        toolbarTop: rect?.top,
        toolbarBottom: rect?.bottom,
        compareVisible: !!compare && !!rect && rect.top >= -1 && rect.bottom > 0,
        selected: compare?.getAttribute('href')?.split('ids=')[1]?.split(',').length ?? 0,
      };
    }""")
    print(result)
    assert result["scrollY"] >= 20000, "page did not scroll enough to test sticky behavior"
    assert result["selected"] == 3, "selection did not take effect"
    assert result["compareVisible"], "desktop compare toolbar disappeared while scrolling"

    mobile = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True)
    mobile.goto("http://127.0.0.1:5173/", wait_until="networkidle")
    mobile.locator(".board-row input[type='checkbox']").first.check()
    mobile_result = mobile.evaluate("""() => ({
      viewportWidth: window.innerWidth,
      pageWidth: document.body.scrollWidth,
      dockVisible: getComputedStyle(document.querySelector('.mobile-compare-dock')).display !== 'none',
    })""")
    print(mobile_result)
    assert mobile_result["dockVisible"], "mobile compare dock disappeared"
    assert mobile_result["pageWidth"] <= mobile_result["viewportWidth"], "mobile page overflows horizontally"
    browser.close()
