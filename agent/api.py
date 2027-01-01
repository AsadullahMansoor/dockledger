import os
import time
from pathlib import Path
from typing import Literal

import httpx
import psycopg
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from .engine import customers, norm, parse, products

app = FastAPI(title="DockLedger")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_methods=["GET", "POST"],
    allow_headers=["content-type"],
)
DSN = os.getenv("DATABASE_URL", "postgresql://dock:dock@127.0.0.1:55432/dock")


def db():
    return psycopg.connect(DSN, row_factory=dict_row)


class Message(BaseModel):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    customer: str
    channel: Literal["text", "email", "WhatsApp"]
    body: str = Field(min_length=1, max_length=4000)


class Line(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sku: str
    qty: int = Field(strict=True, gt=0, le=9999)
    unit: str
    source: int | None = Field(default=None, ge=0)


class Approval(BaseModel):
    intent: Literal["new", "change", "cancel"]
    lines: list[Line] = Field(max_length=50)
    target: str | None = None
    version: int | None = None


def setup():
    with db() as c:
        c.execute(Path("schema.sql").read_text())
        for cust in customers.values():
            for order in cust["history"]:
                c.execute(
                    "INSERT INTO orders(id,customer,lines,updated) VALUES(%s,%s,%s,now() - %s * interval '1 day') ON CONFLICT DO NOTHING",
                    (order["id"], cust["id"], Jsonb(order["lines"]), order["days"]),
                )


def get(c, key):
    row = c.execute("SELECT * FROM inbox WHERE id=%s FOR UPDATE", (key,)).fetchone()
    if not row:
        raise HTTPException(404, "Message not found")
    return row


@app.get("/desk")
def desk():
    with db() as c:
        return dict(
            products=list(products.values()),
            customers=list(customers.values()),
            inbox=c.execute("SELECT * FROM inbox ORDER BY created DESC").fetchall(),
            orders=c.execute("SELECT * FROM orders ORDER BY updated DESC").fetchall(),
            receipts=c.execute(
                "SELECT * FROM receipts ORDER BY posted DESC"
            ).fetchall(),
        )


@app.post("/messages")
def receive(m: Message):
    if m.customer not in customers or not m.body.strip():
        raise HTTPException(422, "Unknown account or empty message")
    with db() as c:
        c.execute(
            "INSERT INTO inbox(id,customer,channel,body) VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING",
            (m.id, m.customer, m.channel, m.body),
        )
        r = get(c, m.id)
        if any(r[k] != v for k, v in m.model_dump().items()):
            raise HTTPException(409, "Message ID already used with different content")
    return process(m.id)


def process(key):
    with db() as c:
        r = get(c, key)
        if r["state"] not in ("received", "parse_error"):
            return r
        aliases = {
            a["phrase"]: a["sku"]
            for a in c.execute(
                "SELECT phrase,sku FROM aliases WHERE customer=%s", (r["customer"],)
            )
        }
        try:
            draft = parse(r["body"], r["customer"], aliases)
            state = "review" if draft["reasons"] else "ready"
            c.execute(
                "UPDATE inbox SET state=%s,draft=%s,error=NULL WHERE id=%s",
                (state, Jsonb(draft), key),
            )
        except Exception as e:
            c.execute(
                "UPDATE inbox SET state='parse_error',error=%s WHERE id=%s",
                (
                    "Extraction failed: "
                    + type(e).__name__
                    + ". Check model service and settings.",
                    key,
                ),
            )
        return get(c, key)


@app.post("/messages/{key}/reject")
def reject(key: str):
    with db() as c:
        if get(c, key)["state"] not in ("review", "ready", "parse_error"):
            raise HTTPException(409, "Already decided")
        c.execute("UPDATE inbox SET state='rejected',error=NULL WHERE id=%s", (key,))
        return get(c, key)


@app.post("/messages/{key}/approve")
def approve(key: str, a: Approval):
    with db() as c:
        r = get(c, key)
        if r["state"] not in ("review", "ready"):
            raise HTTPException(409, "Already decided")
        if bool(a.lines) != (a.intent != "cancel") or len(
            {l.sku for l in a.lines}
        ) != len(a.lines):
            raise HTTPException(422, "Check line count and combine duplicate SKUs")
        if a.intent == "new":
            if a.target is not None or a.version is not None:
                raise HTTPException(422, "New order cannot have target")
        elif not c.execute(
            "SELECT id FROM orders WHERE id=%s AND customer=%s AND version=%s AND NOT cancelled",
            (a.target, r["customer"], a.version),
        ).fetchone():
            raise HTTPException(409, "Select a current open order for this customer")
        for l in a.lines:
            if products.get(l.sku, {}).get("unit") != l.unit:
                raise HTTPException(422, "Invalid product or unit")
            original = r["draft"]["lines"]
            if l.source is not None and l.source < len(original):
                old = original[l.source]
                phrase = norm(old["name"])
                if phrase and old["sku"] != l.sku and phrase in norm(r["body"]):
                    c.execute(
                        "INSERT INTO aliases VALUES(%s,%s,%s) ON CONFLICT(customer,phrase) DO UPDATE SET sku=excluded.sku",
                        (r["customer"], phrase, l.sku),
                    )
        payload = dict(
            id=key,
            customer=r["customer"],
            intent=a.intent,
            target=a.target,
            version=a.version,
            lines=[l.model_dump(exclude={"source"}) for l in a.lines],
        )
        c.execute(
            "UPDATE inbox SET state='posting',approval=%s,error=NULL WHERE id=%s",
            (Jsonb(payload), key),
        )
    return post(key)


def post(key):
    with db() as c:
        r = c.execute("SELECT * FROM inbox WHERE id=%s", (key,)).fetchone()
    state, error = (
        "erp_error",
        "ERP unavailable after three attempts. Retry the saved approval.",
    )
    for attempt in range(3):
        try:
            response = httpx.post(
                os.getenv("ERP_URL", "http://127.0.0.1:3000/api/erp"),
                headers={
                    "Authorization": "Bearer " + os.getenv("ERP_TOKEN", "demo-local")
                },
                json=r["approval"],
                timeout=15,
            )
            if response.status_code == 409:
                state, error = "review", "Order changed. Recheck the current version."
                break
            response.raise_for_status()
            if response.json().get("id"):
                state, error = "posted", None
                break
        except (httpx.HTTPError, ValueError):
            pass
        time.sleep(0.2 * 2**attempt)
    with db() as c:
        c.execute(
            """UPDATE inbox SET state=%s,error=%s,approval=CASE WHEN %s THEN NULL ELSE approval END
                     WHERE id=%s AND state IN ('posting','erp_error') AND approval=%s""",
            (state, error, state == "review", key, Jsonb(r["approval"])),
        )
        return get(c, key)


@app.post("/messages/{key}/retry")
def retry(key: str):
    with db() as c:
        state = get(c, key)["state"]
    if state in ("erp_error", "posting"):
        return post(key)
    if state in ("received", "parse_error"):
        return process(key)
    raise HTTPException(409, "Nothing to retry")


if __name__ == "__main__":
    setup()
