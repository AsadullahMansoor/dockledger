"""Stateless Vercel entry point. The original full-stack service is agent.api."""

import os
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from agent.engine import customers, norm, parse, products

os.environ.update(LLM_PROVIDER="rules", EMBEDDINGS="off")
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


class Sample(BaseModel):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    customer: str
    channel: Literal["text", "email", "WhatsApp"]
    body: str = Field(min_length=1, max_length=1000)
    aliases: dict[str, str] = Field(default_factory=dict, max_length=200)


@app.post("/api/intake")
def intake(m: Sample):
    if m.customer not in customers or not m.body.strip():
        raise HTTPException(422, "Check customer and message")
    if any(len(k) > 180 or v not in products for k, v in m.aliases.items()):
        raise HTTPException(422, "Invalid buyer alias")
    draft = parse(m.body, m.customer, {norm(k): v for k, v in m.aliases.items()})
    return dict(
        **m.model_dump(exclude={"aliases"}),
        created=datetime.now(timezone.utc),
        state="review" if draft["reasons"] else "ready",
        draft=draft,
        approval=None,
        error=None,
    )


@app.get("/api/intake")
def seed():
    now = datetime.now(timezone.utc)
    orders = [
        dict(
            id=o["id"],
            customer=c["id"],
            version=1,
            cancelled=False,
            updated=now - timedelta(days=o["days"]),
            lines=o["lines"],
        )
        for c in customers.values()
        for o in c["history"]
    ]
    orders.sort(key=lambda row: row["updated"], reverse=True)
    examples = json.loads(Path("data/dev.json").read_text(encoding="utf8"))[:7]
    first = Sample(
        id="pier-101",
        customer="C01",
        channel="WhatsApp",
        body="Hi, could you send 2 cases Cape yellowfin tuna, 3 cases house rice and 1 case Atlas spinach for tomorrow? Thanks!",
    )
    inbox = [intake(first)] + [intake(Sample(**e)) for e in examples]
    for row, minutes in zip(inbox, [2, 8, 14, 26, 31, 39, 47, 55]):
        row["created"] = now - timedelta(minutes=minutes)
    return dict(
        products=list(products.values()),
        customers=list(customers.values()),
        orders=orders,
        receipts=[],
        aliases={},
        inbox=inbox,
    )
