"""Painted town-map wiring and live road / plant placement.

Empty DB only. Does not open kids_town.db for writes.
"""
from __future__ import annotations

import os
import socket
import subprocess
import sys

import pytest

from tests.factories import TEST_KID_PIN, init_empty_db, insert_kid

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROD_DB = os.path.join(REPO, "kids_town.db")
MAP = os.path.join(REPO, "assets", "art-town-map")
KID_USERNAME = "test_paint_kid"
KID_NAME = "Paint Kid"


def _prod_untouched():
    assert os.path.isfile(PROD_DB)


def _playwright_unavailable_reason():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return (
            "playwright package not installed. "
            "Install: pip install -r requirements.txt && python -m playwright install chromium"
        )
    try:
        with sync_playwright() as playwright:
            exe = playwright.chromium.executable_path
        if not exe or not os.path.isfile(exe):
            return (
                "Playwright Chromium browser is not installed. "
                "Run: python -m playwright install chromium"
            )
    except Exception as exc:
        return (
            f"Playwright Chromium is not available ({exc}). "
            "Run: python -m playwright install chromium"
        )
    return None


_PW_SKIP = _playwright_unavailable_reason()


def _free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _wait_port(port, timeout=30):
    import time

    for _ in range(timeout * 2):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=1).close()
            return True
        except OSError:
            time.sleep(0.5)
    return False


@pytest.mark.case_id("TC-TOWN-PAINT-01")
def test_painted_map_source_keeps_live_grid_and_skips_review_bake():
    """TC-TOWN-PAINT-01 仍是 8×8；不用廣場 B，也不把審查截圖當 live 背景。"""
    js = open(os.path.join(REPO, "town-four-scene.js"), encoding="utf-8").read()
    css = open(os.path.join(REPO, "town-four-scene.css"), encoding="utf-8").read()
    html = open(os.path.join(REPO, "index.html"), encoding="utf-8").read()
    assert "var COLS = 8;" in js
    assert "var ROWS = 8;" in js
    assert "bg-town-plaza.jpg is not applied" in js
    blob = js + css + html
    assert "bg-town-plaza" not in css
    assert "bg-town-plaza" not in html
    assert "review-2-revised-81-open-grass" not in blob
    assert "review-2-corner-garden" not in blob
    assert "painted-meadow.png" in blob
    assert "painted-cobble.png" in blob
    assert "paintRoadStrip" in js
    assert "stone-diamond.png" in blob
    assert "tree-cut3.png" in blob
    assert "bush-lobe-28.png" in blob
    assert "orange-flower-9.png" in blob
    assert "裝飾小鎮" in html
    assert "assets/road.png" not in js
    assert "assets/tree.png" not in js
    _prod_untouched()


@pytest.mark.case_id("TC-TOWN-PAINT-02")
def test_painted_assets_are_served(client):
    """TC-TOWN-PAINT-02 彩繪草地、道路、石環與植物切圖可由 /kids/ 讀取。"""
    for name in (
        "painted-meadow.png",
        "road-diamond.png",
        "stone-diamond.png",
        "tree-cut3.png",
        "bush-lobe-28.png",
        "orange-flower-9.png",
        "orange-flower-5.png",
    ):
        path = os.path.join(MAP, name)
        assert os.path.isfile(path), name
        response = client.get("/kids/assets/art-town-map/" + name)
        assert response.status_code == 200, name
        assert response.data[:8] == b"\x89PNG\r\n\x1a\n"
    plaza = client.get("/kids/assets/art-locked-2026-11-04/originals/bg-town-plaza.jpg")
    assert plaza.status_code == 200
    _prod_untouched()


@pytest.fixture(scope="module")
def paint_base_url(tmp_path_factory):
    if _PW_SKIP:
        pytest.skip(_PW_SKIP)
    _prod_untouched()
    dst = str(tmp_path_factory.mktemp("paint-db") / "paint.db")
    import backend_v2 as backend

    init_empty_db(backend, dst)
    kid = insert_kid(
        dst,
        name=KID_NAME,
        username=KID_USERNAME,
        pin=TEST_KID_PIN,
        level=8,
        points=800,
    )
    db = __import__("sqlite3").connect(dst)
    row = db.execute("SELECT id FROM building_defs WHERE name=?", ("探險公會",)).fetchone()
    db.execute(
        "INSERT INTO buildings (kid_id, def_id, plot_idx, level, cell_x, cell_y, stored) "
        "VALUES (?, ?, 0, 1, 2, 0, 0)",
        (kid["id"], row[0]),
    )
    db.commit()
    db.close()
    port = _free_port()
    log_path = dst + ".server.log"
    logf = open(log_path, "w", encoding="utf-8")
    proc = subprocess.Popen(
        [sys.executable, "-u", os.path.join(REPO, "tests", "_run_server.py"), dst, str(port)],
        cwd=REPO,
        stdout=logf,
        stderr=subprocess.STDOUT,
        env={**os.environ, "KIDS_TOWN_SECRET_KEY": "town-paint-secret"},
    )
    if not _wait_port(port):
        logf.flush()
        detail = open(log_path, encoding="utf-8").read()
        proc.kill()
        raise AssertionError(f"paint server failed on {port}:\n{detail}")
    yield f"http://127.0.0.1:{port}"
    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
    logf.close()
    _prod_untouched()


@pytest.fixture()
def page(paint_base_url):
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        context = browser.new_context(viewport={"width": 1280, "height": 720})
        pg = context.new_page()
        yield pg
        context.close()
        browser.close()


def _login(page, base_url, query=""):
    page.goto(f"{base_url}/kids/{query}")
    page.locator("#loginUsername").wait_for(state="visible", timeout=8000)
    page.locator("#loginUsername").fill(KID_USERNAME)
    page.locator("#loginPassword").fill(TEST_KID_PIN)
    with page.expect_response(
        lambda response: "/api/auth/login" in response.url and response.request.method == "POST"
    ) as caught:
        page.get_by_role("button", name="進入小鎮").click()
    assert caught.value.status == 200, caught.value.text()
    page.locator("#townMap").wait_for(state="visible", timeout=8000)
    page.wait_for_function(
        """() => document.querySelectorAll('#townMap .pad[data-zone="buildable"]').length === 64
          && document.querySelectorAll('#townMap .pad[data-zone="locked"]').length === 36""",
        timeout=8000,
    )


def _click_cell(page, col, row):
    page.locator(
        f'#townMap .pad[data-zone="buildable"][data-col="{col}"][data-row="{row}"] .cell-btn'
    ).click()


def _tiles(page, base_url):
    return page.evaluate(
        """async () => {
          const session = await fetch('/api/auth/session', {credentials:'same-origin'}).then(r => r.json());
          const kidId = session.user && session.user.id;
          const town = await fetch('/api/kids/' + kidId + '/town', {credentials:'same-origin'}).then(r => r.json());
          return town.tiles || [];
        }"""
    )


@pytest.mark.case_id("TC-FE-TOWN-PAINT-01")
def test_art_preview_paints_open_grass_and_art_off_keeps_plots(page, paint_base_url):
    """TC-FE-TOWN-PAINT-01 美術預覽開：連續草地、石環、植物切圖、建築約 81%。關：仍是舊地塊。"""
    _login(page, paint_base_url)
    off = page.evaluate(
        """() => {
          const slab = document.querySelector('#townMap .pad[data-zone="buildable"] > .slab');
          return {
            art: document.documentElement.classList.contains('kt-art-abc'),
            slab: slab ? (slab.getAttribute('src') || '') : '',
            hidden: slab ? slab.hidden || getComputedStyle(slab).display === 'none' || getComputedStyle(slab).opacity === '0' : true
          };
        }"""
    )
    assert off["art"] is False
    assert "ground-plot.svg" in off["slab"]
    assert off["hidden"] is False

    _login(page, paint_base_url, "?art=abc")
    page.locator("#artAbcFrame").wait_for(state="visible", timeout=8000)
    on = page.evaluate(
        """() => {
          const map = document.getElementById('townMap');
          const slab = document.querySelector('#townMap .pad[data-zone="buildable"] > .slab');
          const locked = document.querySelector('#townMap .pad[data-zone="locked"] > .stone-slab');
          const meadow = getComputedStyle(map).backgroundImage;
          const cutout = document.querySelector('#townMap .sprite.is-locked-cutout');
          const pad = cutout && cutout.closest('.pad');
          return {
            art: document.documentElement.classList.contains('kt-art-abc'),
            meadow: meadow,
            slabHidden: !slab || slab.hidden || getComputedStyle(slab).opacity === '0' || getComputedStyle(slab).visibility === 'hidden',
            locked: locked && !locked.hidden ? 'stone-diamond.png' : '',
            cutoutWidth: cutout ? cutout.getBoundingClientRect().width : 0,
            padWidth: pad ? pad.getBoundingClientRect().width : 0,
            garden: document.querySelectorAll('#townMap .garden-plant').length,
            plaza: meadow.includes('bg-town-plaza') || meadow.includes('review-2')
          };
        }"""
    )
    assert on["art"] is True
    assert "painted-meadow.png" in on["meadow"]
    assert on["slabHidden"] is True
    assert "stone-diamond.png" in on["locked"]
    assert on["plaza"] is False
    assert on["garden"] >= 4
    assert on["padWidth"] > 0
    ratio = on["cutoutWidth"] / on["padWidth"]
    assert 0.74 <= ratio <= 0.88, ratio
    _prod_untouched()


@pytest.mark.case_id("TC-FE-TOWN-TILE-01")
def test_player_places_sees_reloads_and_removes_road_and_tree(page, paint_base_url):
    """TC-FE-TOWN-TILE-01 玩家可鋪路、種樹、看見相連道路、重新載入仍在、再移除。"""
    _login(page, paint_base_url, "?art=abc")
    page.get_by_role("button", name="裝飾小鎮").click()
    page.get_by_role("button", name="鋪設道路").click()
    _click_cell(page, 3, 3)
    page.wait_for_function(
        """() => {
          const road = document.querySelector('#townMap .pad[data-col="3"][data-row="3"] .road-slab');
          return road && !road.hidden;
        }""",
        timeout=8000,
    )
    _click_cell(page, 4, 3)
    page.wait_for_function(
        """() => {
          const road = document.querySelector('#townMap .pad[data-col="4"][data-row="3"] .road-slab');
          return road && !road.hidden;
        }""",
        timeout=8000,
    )
    page.get_by_role("button", name="種植樹木").click()
    _click_cell(page, 3, 5)
    page.wait_for_function(
        """() => {
          const plant = document.querySelector('#townMap .pad[data-col="3"][data-row="5"] .plant-sprite');
          return plant && /tree-cut3|bush-lobe-28|orange-flower/.test(plant.getAttribute('src') || '');
        }""",
        timeout=8000,
    )
    tiles = _tiles(page, paint_base_url)
    kinds = {(t["cell_x"], t["cell_y"], t["tile_type"]) for t in tiles}
    assert (3, 3, "road") in kinds
    assert (4, 3, "road") in kinds
    assert (3, 5, "tree") in kinds

    page.reload()
    if page.locator("#loginUsername").is_visible():
        _login(page, paint_base_url, "?art=abc")
    page.locator("#townMap").wait_for(state="visible", timeout=8000)
    page.wait_for_function(
        """() => {
          const a = document.querySelector('#townMap .pad[data-col="3"][data-row="3"] .road-slab');
          const b = document.querySelector('#townMap .pad[data-col="4"][data-row="3"] .road-slab');
          const plant = document.querySelector('#townMap .pad[data-col="3"][data-row="5"] .plant-sprite');
          return a && !a.hidden && b && !b.hidden && plant && !plant.hidden;
        }""",
        timeout=8000,
    )

    page.get_by_role("button", name="我要起屋").click()
    page.locator("#listLauncher").click()
    page.get_by_role("button", name="圖書館").click()
    _click_cell(page, 3, 3)
    blocked = page.evaluate(
        """() => {
          const go = document.getElementById('btnToScene3');
          return { disabled: !go || go.disabled, toast: document.body.innerText };
        }"""
    )
    assert blocked["disabled"] is True

    page.get_by_role("button", name="返回地圖").click()
    page.get_by_role("button", name="裝飾小鎮").click()
    _click_cell(page, 3, 3)
    page.wait_for_function(
        """() => {
          const road = document.querySelector('#townMap .pad[data-col="3"][data-row="3"] .road-slab');
          return !road || road.hidden;
        }""",
        timeout=8000,
    )
    after = _tiles(page, paint_base_url)
    left = {(t["cell_x"], t["cell_y"], t["tile_type"]) for t in after}
    assert (3, 3, "road") not in left
    assert (4, 3, "road") in left
    assert (3, 5, "tree") in left
    _prod_untouched()
