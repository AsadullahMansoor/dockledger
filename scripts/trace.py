"""Demonstrate a buyer-specific correction and replay on a running synthetic desk."""

import os
from uuid import uuid4
import httpx

base = os.getenv("AGENT_URL", "http://127.0.0.1:8000")
with httpx.Client(base_url=base, timeout=240) as client:

    def send(path, data):
        r = client.post(path, json=data)
        r.raise_for_status()
        return r.json()

    key = "trace-" + uuid4().hex[:10]
    # Unique account shorthand keeps this demonstration repeatable.
    phrase = "counter special " + key
    message = dict(id=key, customer="C02", channel="WhatsApp", body="3 cases " + phrase)
    draft = send("/messages", message)
    print("Received", message["body"], "->", draft["state"])
    assert draft["state"] == "review", draft
    print("Held:", draft["draft"]["reasons"])
    print("Simulated reviewer confirms Cape yellowfin, five 2 lb bags.")
    approved = send(
        "/messages/" + key + "/approve",
        dict(intent="new", lines=[dict(sku="DL004", unit="case", qty=3, source=0)]),
    )
    assert approved["state"] == "posted", approved
    print("Replay:", send("/messages", message)["state"])
    desk = client.get("/desk").raise_for_status().json()
    receipts = [r for r in desk["receipts"] if r["id"] == key]
    orders = [o for o in desk["orders"] if o["id"] == "PO-" + key]
    assert len(receipts) == len(orders) == 1
    print("One order and one receipt.", orders[0]["lines"])
    for customer in ["C02", "C03"]:
        next_msg = send(
            "/messages", {**message, "customer": customer, "id": key + "-" + customer}
        )
        print(customer, next_msg["state"], next_msg["draft"]["lines"][0]["sku"])
        if customer == "C02":
            assert next_msg["draft"]["lines"][0]["sku"] == "DL004"
        else:
            assert next_msg["state"] == "review"
        send("/messages/" + next_msg["id"] + "/reject", {})
