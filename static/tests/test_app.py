"""End-to-end tests for SLV Roadlines Auth, Billing API, Database, and PDF Generator."""

from __future__ import annotations

import importlib
from pathlib import Path

import pytest
from fastapi import HTTPException

import database
from pdf_generator import generate_bill_pdf
from utils import format_indian_currency, number_to_indian_words


@pytest.fixture()
def app_mod(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    test_db = tmp_path / "test_slv.db"
    monkeypatch.setattr(database, "DB_PATH", test_db)
    database.init_db()

    import app as app_module

    importlib.reload(app_module)
    monkeypatch.setattr(database, "DB_PATH", test_db)
    database.init_db()
    return app_module


def test_number_to_words_and_currency() -> None:
    assert number_to_indian_words(47000) == "Forty Seven Thousand Rupees Only"
    assert number_to_indian_words(1395635) == "Thirteen Lakh Ninety Five Thousand Six Hundred Thirty Five Rupees Only"
    assert format_indian_currency(47000) == "47,000"
    assert format_indian_currency(1395635) == "13,95,635"


def test_full_auth_billing_and_pdf_lifecycle(app_mod) -> None:
    # 1. Static files & logo asset exist
    index_resp = app_mod.serve_index()
    html = Path(index_resp.path).read_text(encoding="utf-8")
    assert "SLV ROADLINES" in html
    assert "/static/assets/slv-roadlines-logo.png" in html
    assert (Path(app_mod.STATIC_DIR) / "assets" / "slv-roadlines-logo.png").exists()

    # 2. Register user account
    reg = app_mod.register(
        app_mod.RegisterRequest(
            username="arunkumar",
            full_name="Arun Kumar",
            email="Arunkumarm0919@gmail.com",
            password="secret123",
        )
    )
    assert reg["user"]["username"] == "arunkumar"

    # Duplicate username rejected with 409
    with pytest.raises(HTTPException) as dup_exc:
        app_mod.register(
            app_mod.RegisterRequest(
                username="arunkumar",
                full_name="Arun Duplicate",
                email="",
                password="secret123",
            )
        )
    assert dup_exc.value.status_code == 409

    # 3. Login with username & password -> JWT -> get_current_user
    login = app_mod.login(app_mod.LoginRequest(username="arunkumar", password="secret123"))
    token = login["token"]
    current_user = app_mod.get_current_user(authorization=f"Bearer {token}")
    assert current_user["username"] == "arunkumar"

    # Wrong password rejected
    with pytest.raises(HTTPException) as bad_pw:
        app_mod.login(app_mod.LoginRequest(username="arunkumar", password="wrong"))
    assert bad_pw.value.status_code == 401

    # 4. Create consignment bill matching Excel Sheet1
    payload = app_mod.BillPayload(
        consignment_no="1",
        consignment_date="12/8/2026",
        consigner_name="MAHESHWARI PLYWOODS",
        consigner_address="NO.39,31ST CROSS,5TH BLOCK\nRAJAJINAGAR,BANGALORE-560010",
        consigner_state="KARNATAKA",
        consigner_code="29",
        consigner_gstin="29AEGPM7400J1ZC",
        consignee_name="AMBIKA ENTERPRISES",
        consignee_address="#27-12-35,CHELTA BAZAR\nGOVERNORPET\nVIJAYAWADA-520002",
        consignee_state="ANDHRA PRADESH",
        consignee_code="37",
        consignee_gstin="37AEVPS1565D1Z1",
        items=[
            app_mod.BillItem(
                sl_no="1",
                particulars="FREIGHT CHARGES FOR OUTSTATION",
                weight_kgs="25.000",
                amount=47000,
            )
        ],
        pf_charges=0,
        other_charges=0,
        ewb_no="EWB9988776655",
        valid_up_to="15/08/2026",
        value_of_goods="1395635",
        delivery_source="DOBBASPET TO VIJAYAWADA",
    )

    created = app_mod.create_bill(payload, current_user=current_user)
    bill = created["bill"]
    bill_id = bill["id"]
    assert bill["net_amount"] == 47000.0
    assert bill["gross_amount"] == 47000.0
    assert bill["amount_in_words"] == "Forty Seven Thousand Rupees Only"

    # 5. Next consignment no & saved parties
    assert app_mod.next_consignment_no(current_user=current_user)["next_no"] == "2"
    parties = app_mod.get_saved_parties(current_user=current_user)
    assert parties["consigner"][0]["name"] == "MAHESHWARI PLYWOODS"
    assert parties["consignee"][0]["name"] == "AMBIKA ENTERPRISES"

    # 6. Edit bill
    payload.pf_charges = 1500
    payload.other_charges = 500
    updated = app_mod.update_bill(bill_id, payload, current_user=current_user)
    assert updated["bill"]["gross_amount"] == 49000.0
    assert updated["bill"]["amount_in_words"] == "Forty Nine Thousand Rupees Only"

    # 7. Search & view bill
    listed = app_mod.list_bills(search="AMBIKA", current_user=current_user)
    assert listed["summary"]["total_bills"] == 1
    assert listed["summary"]["total_gross"] == 49000.0
    fetched = app_mod.get_bill(bill_id, current_user=current_user)
    assert fetched["bill"]["consignment_no"] == "1"

    # 8. Download PDF (with embedded SLV Roadlines photo)
    pdf_resp = app_mod.download_bill_pdf(bill_id, current_user=current_user)
    assert pdf_resp.media_type == "application/pdf"
    assert pdf_resp.body[:5] == b"%PDF-"
    assert len(pdf_resp.body) > 2000
    assert generate_bill_pdf(fetched["bill"])[:5] == b"%PDF-"

    # 9. Delete bill
    app_mod.delete_bill(bill_id, current_user=current_user)
    after = app_mod.list_bills(search="", current_user=current_user)
    assert after["summary"]["total_bills"] == 0
