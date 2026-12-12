"""SQLite database layer for SLV Roadlines Billing System."""

from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

def _default_db_path() -> Path:
    env_path = os.environ.get("SLV_DB_PATH", "").strip()
    if env_path:
        return Path(env_path)
    if os.environ.get("VERCEL"):
        return Path("/tmp/slv_billing.db")
    return Path(__file__).resolve().parent / "slv_billing.db"


DB_PATH = _default_db_path()


def get_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                full_name TEXT NOT NULL,
                email TEXT DEFAULT '',
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS bills (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                consignment_no TEXT NOT NULL,
                consignment_date TEXT NOT NULL,
                company_name TEXT NOT NULL DEFAULT 'SLV ROADLINES',
                company_address_line1 TEXT NOT NULL DEFAULT '2Nd Floor, Building No. 251/365/288/21 Madhugiri Road,',
                company_address_line2 TEXT NOT NULL DEFAULT 'Near Canara Bank, Dobaspet Industrial Area, Bengaluru Rural- 562 111.',
                company_email TEXT NOT NULL DEFAULT 'Arunkumarm0919@gmail.com',
                company_mobile TEXT NOT NULL DEFAULT '6362710919',
                rcm_banner TEXT NOT NULL DEFAULT 'GST PAYABLE BY CUSTOMER UNDER RCM BASIS',
                our_gstin TEXT NOT NULL DEFAULT '29DWNPA8908M1ZS',
                our_state TEXT NOT NULL DEFAULT 'Karnataka',
                our_state_code TEXT NOT NULL DEFAULT '29',
                consigner_name TEXT NOT NULL,
                consigner_address TEXT NOT NULL DEFAULT '',
                consigner_state TEXT NOT NULL DEFAULT '',
                consigner_code TEXT NOT NULL DEFAULT '',
                consigner_gstin TEXT NOT NULL DEFAULT '',
                consignee_name TEXT NOT NULL,
                consignee_address TEXT NOT NULL DEFAULT '',
                consignee_state TEXT NOT NULL DEFAULT '',
                consignee_code TEXT NOT NULL DEFAULT '',
                consignee_gstin TEXT NOT NULL DEFAULT '',
                items_json TEXT NOT NULL,
                net_amount REAL NOT NULL DEFAULT 0,
                pf_charges REAL NOT NULL DEFAULT 0,
                other_charges REAL NOT NULL DEFAULT 0,
                gross_amount REAL NOT NULL DEFAULT 0,
                amount_in_words TEXT NOT NULL DEFAULT '',
                ewb_no TEXT NOT NULL DEFAULT '',
                valid_up_to TEXT NOT NULL DEFAULT '',
                value_of_goods TEXT NOT NULL DEFAULT '',
                delivery_source TEXT NOT NULL DEFAULT '',
                bank_name TEXT NOT NULL DEFAULT 'SLV ROADLINES',
                bank_account_no TEXT NOT NULL DEFAULT '50200125710826',
                bank_ifsc TEXT NOT NULL DEFAULT 'HDFC0002736',
                bank_branch TEXT NOT NULL DEFAULT 'DOBBASPET',
                jurisdiction_note TEXT NOT NULL DEFAULT 'Subject to Bangalore Jurisdiction',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_bills_user_id ON bills(user_id);
            CREATE INDEX IF NOT EXISTS idx_bills_consignment_no ON bills(user_id, consignment_no);

            CREATE TABLE IF NOT EXISTS saved_parties (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                party_type TEXT NOT NULL CHECK(party_type IN ('consigner', 'consignee')),
                name TEXT NOT NULL,
                address TEXT NOT NULL DEFAULT '',
                state TEXT NOT NULL DEFAULT '',
                code TEXT NOT NULL DEFAULT '',
                gstin TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                UNIQUE(user_id, party_type, name),
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def create_user(username: str, full_name: str, email: str, password_hash: str) -> dict[str, Any]:
    now = _now_iso()
    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO users (username, full_name, email, password_hash, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (username.strip(), full_name.strip(), email.strip(), password_hash, now),
        )
        row = conn.execute(
            "SELECT id, username, full_name, email, created_at FROM users WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
    return dict(row)


def get_user_by_username(username: str) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ? COLLATE NOCASE",
            (username.strip(),),
        ).fetchone()
    return dict(row) if row else None


def get_user_by_id(user_id: int) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, username, full_name, email, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
    return dict(row) if row else None


def _row_to_bill(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    try:
        data["items"] = json.loads(data.pop("items_json"))
    except (json.JSONDecodeError, TypeError):
        data["items"] = []
    return data


def get_next_consignment_no(user_id: int) -> str:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT consignment_no FROM bills WHERE user_id = ?",
            (user_id,),
        ).fetchall()
    max_num = 0
    for r in rows:
        val = str(r["consignment_no"]).strip()
        if val.isdigit():
            max_num = max(max_num, int(val))
    return str(max_num + 1)


def _upsert_party(
    conn: sqlite3.Connection,
    user_id: int,
    party_type: str,
    name: str,
    address: str,
    state: str,
    code: str,
    gstin: str,
    now: str,
) -> None:
    clean_name = name.strip()
    if not clean_name:
        return
    conn.execute(
        """
        INSERT INTO saved_parties (user_id, party_type, name, address, state, code, gstin, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, party_type, name) DO UPDATE SET
            address = excluded.address,
            state = excluded.state,
            code = excluded.code,
            gstin = excluded.gstin,
            updated_at = excluded.updated_at
        """,
        (user_id, party_type, clean_name, address.strip(), state.strip(), code.strip(), gstin.strip(), now),
    )


def create_bill(user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
    now = _now_iso()
    items_json = json.dumps(payload.get("items", []))
    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO bills (
                user_id, consignment_no, consignment_date,
                company_name, company_address_line1, company_address_line2,
                company_email, company_mobile, rcm_banner,
                our_gstin, our_state, our_state_code,
                consigner_name, consigner_address, consigner_state, consigner_code, consigner_gstin,
                consignee_name, consignee_address, consignee_state, consignee_code, consignee_gstin,
                items_json, net_amount, pf_charges, other_charges, gross_amount, amount_in_words,
                ewb_no, valid_up_to, value_of_goods, delivery_source,
                bank_name, bank_account_no, bank_ifsc, bank_branch, jurisdiction_note,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                payload["consignment_no"],
                payload["consignment_date"],
                payload["company_name"],
                payload["company_address_line1"],
                payload["company_address_line2"],
                payload["company_email"],
                payload["company_mobile"],
                payload["rcm_banner"],
                payload["our_gstin"],
                payload["our_state"],
                payload["our_state_code"],
                payload["consigner_name"],
                payload["consigner_address"],
                payload["consigner_state"],
                payload["consigner_code"],
                payload["consigner_gstin"],
                payload["consignee_name"],
                payload["consignee_address"],
                payload["consignee_state"],
                payload["consignee_code"],
                payload["consignee_gstin"],
                items_json,
                payload["net_amount"],
                payload["pf_charges"],
                payload["other_charges"],
                payload["gross_amount"],
                payload["amount_in_words"],
                payload["ewb_no"],
                payload["valid_up_to"],
                payload["value_of_goods"],
                payload["delivery_source"],
                payload["bank_name"],
                payload["bank_account_no"],
                payload["bank_ifsc"],
                payload["bank_branch"],
                payload["jurisdiction_note"],
                now,
                now,
            ),
        )
        _upsert_party(
            conn,
            user_id,
            "consigner",
            payload["consigner_name"],
            payload["consigner_address"],
            payload["consigner_state"],
            payload["consigner_code"],
            payload["consigner_gstin"],
            now,
        )
        _upsert_party(
            conn,
            user_id,
            "consignee",
            payload["consignee_name"],
            payload["consignee_address"],
            payload["consignee_state"],
            payload["consignee_code"],
            payload["consignee_gstin"],
            now,
        )
        row = conn.execute("SELECT * FROM bills WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _row_to_bill(row)


def update_bill(user_id: int, bill_id: int, payload: dict[str, Any]) -> dict[str, Any] | None:
    now = _now_iso()
    items_json = json.dumps(payload.get("items", []))
    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id FROM bills WHERE id = ? AND user_id = ?",
            (bill_id, user_id),
        ).fetchone()
        if not existing:
            return None

        conn.execute(
            """
            UPDATE bills SET
                consignment_no = ?, consignment_date = ?,
                company_name = ?, company_address_line1 = ?, company_address_line2 = ?,
                company_email = ?, company_mobile = ?, rcm_banner = ?,
                our_gstin = ?, our_state = ?, our_state_code = ?,
                consigner_name = ?, consigner_address = ?, consigner_state = ?, consigner_code = ?, consigner_gstin = ?,
                consignee_name = ?, consignee_address = ?, consignee_state = ?, consignee_code = ?, consignee_gstin = ?,
                items_json = ?, net_amount = ?, pf_charges = ?, other_charges = ?, gross_amount = ?, amount_in_words = ?,
                ewb_no = ?, valid_up_to = ?, value_of_goods = ?, delivery_source = ?,
                bank_name = ?, bank_account_no = ?, bank_ifsc = ?, bank_branch = ?, jurisdiction_note = ?,
                updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                payload["consignment_no"],
                payload["consignment_date"],
                payload["company_name"],
                payload["company_address_line1"],
                payload["company_address_line2"],
                payload["company_email"],
                payload["company_mobile"],
                payload["rcm_banner"],
                payload["our_gstin"],
                payload["our_state"],
                payload["our_state_code"],
                payload["consigner_name"],
                payload["consigner_address"],
                payload["consigner_state"],
                payload["consigner_code"],
                payload["consigner_gstin"],
                payload["consignee_name"],
                payload["consignee_address"],
                payload["consignee_state"],
                payload["consignee_code"],
                payload["consignee_gstin"],
                items_json,
                payload["net_amount"],
                payload["pf_charges"],
                payload["other_charges"],
                payload["gross_amount"],
                payload["amount_in_words"],
                payload["ewb_no"],
                payload["valid_up_to"],
                payload["value_of_goods"],
                payload["delivery_source"],
                payload["bank_name"],
                payload["bank_account_no"],
                payload["bank_ifsc"],
                payload["bank_branch"],
                payload["jurisdiction_note"],
                now,
                bill_id,
                user_id,
            ),
        )
        _upsert_party(
            conn,
            user_id,
            "consigner",
            payload["consigner_name"],
            payload["consigner_address"],
            payload["consigner_state"],
            payload["consigner_code"],
            payload["consigner_gstin"],
            now,
        )
        _upsert_party(
            conn,
            user_id,
            "consignee",
            payload["consignee_name"],
            payload["consignee_address"],
            payload["consignee_state"],
            payload["consignee_code"],
            payload["consignee_gstin"],
            now,
        )
        row = conn.execute("SELECT * FROM bills WHERE id = ?", (bill_id,)).fetchone()
    return _row_to_bill(row)


def list_bills(user_id: int, search: str = "") -> list[dict[str, Any]]:
    query = "SELECT * FROM bills WHERE user_id = ?"
    params: list[Any] = [user_id]
    if search.strip():
        like = f"%{search.strip()}%"
        query += """
            AND (
                consignment_no LIKE ?
                OR consigner_name LIKE ?
                OR consignee_name LIKE ?
                OR ewb_no LIKE ?
                OR delivery_source LIKE ?
                OR consignment_date LIKE ?
            )
        """
        params.extend([like, like, like, like, like, like])
    query += " ORDER BY id DESC"
    with get_connection() as conn:
        rows = conn.execute(query, params).fetchall()
    return [_row_to_bill(r) for r in rows]


def get_bill(user_id: int, bill_id: int) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM bills WHERE id = ? AND user_id = ?",
            (bill_id, user_id),
        ).fetchone()
    return _row_to_bill(row) if row else None


def delete_bill(user_id: int, bill_id: int) -> bool:
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM bills WHERE id = ? AND user_id = ?",
            (bill_id, user_id),
        )
    return cur.rowcount > 0


def list_saved_parties(user_id: int) -> dict[str, list[dict[str, Any]]]:
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, party_type, name, address, state, code, gstin
            FROM saved_parties
            WHERE user_id = ?
            ORDER BY updated_at DESC
            """,
            (user_id,),
        ).fetchall()
    result: dict[str, list[dict[str, Any]]] = {"consigner": [], "consignee": []}
    for r in rows:
        item = dict(r)
        result[item["party_type"]].append(item)
    return result
