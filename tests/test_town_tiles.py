"""Road and plant tiles on the live 8×8 town.

Empty DB only. Does not open kids_town.db for writes.
"""
from __future__ import annotations

import os

import pytest

from tests.factories import (
    connect_db,
    get_kid_points,
    grant_inventory,
    insert_building,
    set_kid_points,
)
from tests.phase1_helpers import def_id, login_kid

pytestmark = [pytest.mark.phase1]

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROD_DB = os.path.join(REPO, "kids_town.db")


def _prod_untouched(before):
    assert os.path.isfile(PROD_DB)
    after = open(PROD_DB, "rb").read()
    assert after == before


@pytest.fixture()
def prod_bytes():
    with open(PROD_DB, "rb") as handle:
        return handle.read()


def _town_tiles(client, kid_id):
    response = client.get(f"/api/kids/{kid_id}/town")
    assert response.status_code == 200, response.get_data(as_text=True)
    return response.get_json()["tiles"]


def _place_tile(client, kid_id, cell_x, cell_y, tile_type):
    return client.post(
        f"/api/kids/{kid_id}/tiles",
        json={"cell_x": cell_x, "cell_y": cell_y, "tile_type": tile_type},
    )


@pytest.mark.case_id("TC-API-TOWN-TILE-01")
def test_place_road_occupies_cell_and_survives_reload(client, family, test_db, prod_bytes):
    """TC-API-TOWN-TILE-01 鋪路扣 10 金幣，佔格，重新讀取城鎮仍在。"""
    kid_id = family.kid_a.id
    set_kid_points(test_db, kid_id, 40)
    login_kid(client, family)
    placed = _place_tile(client, kid_id, 3, 3, "road")
    assert placed.status_code == 200, placed.get_data(as_text=True)
    body = placed.get_json()
    assert body["action"] == "placed"
    assert body["tile_type"] == "road"
    assert body["cost"] == 10
    assert get_kid_points(test_db, kid_id) == 30
    tiles = _town_tiles(client, kid_id)
    assert {"cell_x": 3, "cell_y": 3, "tile_type": "road"} in tiles
    again = _town_tiles(client, kid_id)
    assert {"cell_x": 3, "cell_y": 3, "tile_type": "road"} in again
    _prod_untouched(prod_bytes)


@pytest.mark.case_id("TC-API-TOWN-TILE-02")
def test_place_tree_occupies_cell_and_survives_reload(client, family, test_db, prod_bytes):
    """TC-API-TOWN-TILE-02 種樹扣 5 金幣，佔格，重新讀取城鎮仍在。"""
    kid_id = family.kid_a.id
    set_kid_points(test_db, kid_id, 40)
    login_kid(client, family)
    placed = _place_tile(client, kid_id, 5, 1, "tree")
    assert placed.status_code == 200, placed.get_data(as_text=True)
    body = placed.get_json()
    assert body["action"] == "placed"
    assert body["cost"] == 5
    assert get_kid_points(test_db, kid_id) == 35
    tiles = _town_tiles(client, kid_id)
    assert {"cell_x": 5, "cell_y": 1, "tile_type": "tree"} in tiles
    _prod_untouched(prod_bytes)


@pytest.mark.case_id("TC-API-TOWN-TILE-03")
def test_second_post_removes_tile_without_refund(client, family, test_db, prod_bytes):
    """TC-API-TOWN-TILE-03 同一格再送一次會移除裝飾，金幣不退還。"""
    kid_id = family.kid_a.id
    set_kid_points(test_db, kid_id, 40)
    login_kid(client, family)
    assert _place_tile(client, kid_id, 2, 6, "road").status_code == 200
    removed = _place_tile(client, kid_id, 2, 6, "road")
    assert removed.status_code == 200, removed.get_data(as_text=True)
    assert removed.get_json()["action"] == "removed"
    assert get_kid_points(test_db, kid_id) == 30
    tiles = _town_tiles(client, kid_id)
    assert all(not (t["cell_x"] == 2 and t["cell_y"] == 6) for t in tiles)
    _prod_untouched(prod_bytes)


@pytest.mark.case_id("TC-API-TOWN-TILE-04")
def test_tile_blocks_building_footprint(client, family, test_db, prod_bytes):
    """TC-API-TOWN-TILE-04 裝飾佔用的那一格不能起屋。旁邊空格仍可起屋。"""
    kid_id = family.kid_a.id
    set_kid_points(test_db, kid_id, 800)
    grant_inventory(test_db, kid_id, {"wood": 40, "brick": 40, "glass": 10, "gear": 10, "gem": 4})
    login_kid(client, family)
    assert _place_tile(client, kid_id, 4, 4, "tree").status_code == 200
    blocked = client.post(
        f"/api/kids/{kid_id}/buildings",
        json={"def_id": def_id(test_db, "library"), "cell_x": 4, "cell_y": 4},
    )
    assert blocked.status_code in (400, 409), blocked.get_data(as_text=True)
    assert "裝飾" in (blocked.get_json() or {}).get("error", "")
    beside = client.post(
        f"/api/kids/{kid_id}/buildings",
        json={"def_id": def_id(test_db, "library"), "cell_x": 3, "cell_y": 4},
    )
    assert beside.status_code == 201, beside.get_data(as_text=True)
    db = connect_db(test_db)
    row = db.execute(
        "SELECT id FROM buildings WHERE kid_id=? AND cell_x=4 AND cell_y=4 AND stored=0",
        (kid_id,),
    ).fetchone()
    neighbor = db.execute(
        "SELECT id FROM buildings WHERE kid_id=? AND cell_x=3 AND cell_y=4 AND stored=0",
        (kid_id,),
    ).fetchone()
    db.close()
    assert row is None
    assert neighbor is not None
    _prod_untouched(prod_bytes)


@pytest.mark.case_id("TC-API-TOWN-TILE-05")
def test_tile_rejects_building_outside_and_poor(client, family, test_db, prod_bytes):
    """TC-API-TOWN-TILE-05 建築物足跡、地圖外、金幣不足都不能放置裝飾。"""
    kid_id = family.kid_a.id
    set_kid_points(test_db, kid_id, 40)
    insert_building(
        test_db, kid_id, def_id(test_db, "gym"), level=1, stored=0, cell_x=2, cell_y=0
    )
    login_kid(client, family)
    on_building = _place_tile(client, kid_id, 2, 0, "road")
    assert on_building.status_code in (400, 409), on_building.get_data(as_text=True)
    beside = _place_tile(client, kid_id, 3, 0, "tree")
    assert beside.status_code == 200, beside.get_data(as_text=True)
    outside = _place_tile(client, kid_id, 8, 0, "road")
    assert outside.status_code == 400, outside.get_data(as_text=True)
    set_kid_points(test_db, kid_id, 4)
    poor = _place_tile(client, kid_id, 6, 6, "road")
    assert poor.status_code == 400, poor.get_data(as_text=True)
    tiles = _town_tiles(client, kid_id)
    assert len(tiles) == 1
    assert tiles[0]["cell_x"] == 3 and tiles[0]["cell_y"] == 0 and tiles[0]["tile_type"] == "tree"
    _prod_untouched(prod_bytes)
