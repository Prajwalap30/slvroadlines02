"""FastAPI application for SLV Roadlines Transportation Billing System."""

from __future__ import annotations

import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import bcrypt
import jwt
from fastapi import Depends, FastAPI, HTTPException, Header, Query, status
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import database
from pdf_generator import generate_bill_pdf
from utils import number_to_indian_words

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
SECRET_FILE = BASE_DIR / ".app_secret"


def _load_or_create_secret() -> str:
    env_secret = os.environ.get("JWT_SECRET", "").strip()
    if env_secret:
        return env_secret
    if SECRET_FILE.exists():
        val = SECRET_FILE.read_text(encoding="utf-8").strip()
        if val:
            return val
    secret = secrets.token_urlsafe(48)
    try:
        SECRET_FILE.write_text(secret, encoding="utf-8")
    except OSError:
        # Read-only deployment filesystem (e.g. serverless)
        pass
    return secret


JWT_SECRET = _load_or_create_secret()
JWT_ALGORITHM = "HS256"
TOKEN_EXPIRY_HOURS = 72

app = FastAPI(title="SLV Roadlines Billing Portal", version="1.0.0")
database.init_db()

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=40)
    full_name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(default="", max_length=120)
    password: str = Field(..., min_length=4, max_length=128)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1)
    password: str = Field(..., min_length=1)


class BillItem(BaseModel):
    sl_no: str = "1"
    particulars: str = ""
    weight_kgs: str = ""
    amount: float = 0.0


class BillPayload(BaseModel):
    consignment_no: str = Field(..., min_length=1)
    consignment_date: str = Field(..., min_length=1)

    company_name: str = "SLV ROADLINES"
    company_address_line1: str = "2Nd Floor, Building No. 251/365/288/21 Madhugiri Road,"
    company_address_line2: str = "Near Canara Bank, Dobaspet Industrial Area, Bengaluru Rural- 562 111."
    company_email: str = "Arunkumarm0919@gmail.com"
    company_mobile: str = "6362710919"
    rcm_banner: str = "GST PAYABLE BY CUSTOMER UNDER RCM BASIS"
    our_gstin: str = "29DWNPA8908M1ZS"
    our_state: str = "Karnataka"
    our_state_code: str = "29"

    consigner_name: str = Field(..., min_length=1)
    consigner_address: str = ""
    consigner_state: str = ""
    consigner_code: str = ""
    consigner_gstin: str = ""

    consignee_name: str = Field(..., min_length=1)
    consignee_address: str = ""
    consignee_state: str = ""
    consignee_code: str = ""
    consignee_gstin: str = ""

    items: list[BillItem] = Field(default_factory=list)
    pf_charges: float = 0.0
    other_charges: float = 0.0
    amount_in_words: str = ""

    ewb_no: str = ""
    valid_up_to: str = ""
    value_of_goods: str = ""
    delivery_source: str = ""

    bank_name: str = "SLV ROADLINES"
    bank_account_no: str = "50200125710826"
    bank_ifsc: str = "HDFC0002736"
    bank_branch: str = "DOBBASPET"
    jurisdiction_note: str = "Subject to Bangalore Jurisdiction"


# ---------------------------------------------------------------------------
# Auth Helpers
# ---------------------------------------------------------------------------


def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def _verify_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))


def _create_token(user_id: int, username: str) -> str:
    payload = {
        "sub": str(user_id),
        "username": username,
        "exp": datetime.now(timezone.utc) + timedelta(hours=TOKEN_EXPIRY_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    token = authorization.split(" ", 1)[1].strip()
    try:
        decoded = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = int(decoded["sub"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired session.") from exc

    user = database.get_user_by_id(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")
    return user


def _normalize_bill_payload(body: BillPayload) -> dict[str, Any]:
    data = body.model_dump()
    clean_items: list[dict[str, Any]] = []
    net_amount = 0.0
    for idx, item in enumerate(data.get("items", []), start=1):
        amt = float(item.get("amount") or 0.0)
        net_amount += amt
        clean_items.append(
            {
                "sl_no": str(item.get("sl_no") or idx).strip() or str(idx),
                "particulars": str(item.get("particulars") or "").strip(),
                "weight_kgs": str(item.get("weight_kgs") or "").strip(),
                "amount": round(amt, 2),
            }
        )

    pf = round(float(data.get("pf_charges") or 0.0), 2)
    other = round(float(data.get("other_charges") or 0.0), 2)
    net_amount = round(net_amount, 2)
    gross_amount = round(net_amount + pf + other, 2)

    words = str(data.get("amount_in_words") or "").strip()
    if not words:
        words = number_to_indian_words(gross_amount)

    data["items"] = clean_items
    data["net_amount"] = net_amount
    data["pf_charges"] = pf
    data["other_charges"] = other
    data["gross_amount"] = gross_amount
    data["amount_in_words"] = words
    return data


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
def health() -> dict[str, str]:
    # Serverless platforms like Vercel have read-only/ephemeral filesystems for SQLite;
    # signal the frontend to use persistent browser storage unless SLV_DB_PATH is configured.
    if os.environ.get("VERCEL") and not os.environ.get("SLV_DB_PATH", "").strip():
        return {"status": "static", "mode": "browser"}
    return {"status": "ok", "mode": "server"}


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterRequest) -> dict[str, Any]:
    clean_username = body.username.strip()
    if " " in clean_username:
        raise HTTPException(status_code=400, detail="Username cannot contain spaces.")

    if database.get_user_by_username(clean_username):
        raise HTTPException(status_code=409, detail="Username is already taken. Please choose another.")

    pw_hash = _hash_password(body.password)
    user = database.create_user(
        username=clean_username,
        full_name=body.full_name,
        email=body.email,
        password_hash=pw_hash,
    )
    return {"message": "Account created successfully. Please sign in.", "user": user}


@app.post("/api/auth/login")
def login(body: LoginRequest) -> dict[str, Any]:
    user_row = database.get_user_by_username(body.username)
    if not user_row or not _verify_password(body.password, user_row["password_hash"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    token = _create_token(user_row["id"], user_row["username"])
    user_safe = {
        "id": user_row["id"],
        "username": user_row["username"],
        "full_name": user_row["full_name"],
        "email": user_row["email"],
        "created_at": user_row["created_at"],
    }
    return {"token": token, "user": user_safe}


@app.get("/api/auth/me")
def me(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": current_user}


@app.get("/api/bills")
def list_bills(
    search: str = Query(default=""),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    bills = database.list_bills(current_user["id"], search=search)
    total_gross = sum(float(b.get("gross_amount") or 0) for b in bills)
    total_weight = 0.0
    for b in bills:
        for item in b.get("items", []):
            raw_wt = str(item.get("weight_kgs") or "").replace(" ", "").replace(",", "")
            try:
                total_weight += float(raw_wt)
            except ValueError:
                pass
    return {
        "bills": bills,
        "summary": {
            "total_bills": len(bills),
            "total_gross": round(total_gross, 2),
            "total_weight": round(total_weight, 3),
        },
    }


@app.get("/api/bills/next-no")
def next_consignment_no(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, str]:
    return {"next_no": database.get_next_consignment_no(current_user["id"])}


@app.get("/api/parties")
def get_saved_parties(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return database.list_saved_parties(current_user["id"])


@app.get("/api/bills/{bill_id}")
def get_bill(bill_id: int, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    bill = database.get_bill(current_user["id"], bill_id)
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    return {"bill": bill}


@app.post("/api/bills", status_code=status.HTTP_201_CREATED)
def create_bill(body: BillPayload, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    normalized = _normalize_bill_payload(body)
    bill = database.create_bill(current_user["id"], normalized)
    return {"bill": bill}


@app.put("/api/bills/{bill_id}")
def update_bill(
    bill_id: int,
    body: BillPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    normalized = _normalize_bill_payload(body)
    bill = database.update_bill(current_user["id"], bill_id, normalized)
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    return {"bill": bill}


@app.delete("/api/bills/{bill_id}")
def delete_bill(bill_id: int, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, str]:
    deleted = database.delete_bill(current_user["id"], bill_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Bill not found.")
    return {"message": "Bill deleted."}


@app.get("/api/bills/{bill_id}/pdf")
def download_bill_pdf(bill_id: int, current_user: dict[str, Any] = Depends(get_current_user)) -> Response:
    bill = database.get_bill(current_user["id"], bill_id)
    if not bill:
        raise HTTPException(status_code=404, detail="Bill not found.")
    pdf_bytes = generate_bill_pdf(bill)
    safe_no = "".join(ch for ch in str(bill.get("consignment_no", bill_id)) if ch.isalnum() or ch in ("-", "_"))
    filename = f"SLV_Consignment_Bill_{safe_no or bill_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
