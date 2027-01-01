import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from agent import api

pytestmark = pytest.mark.skipif(
    os.getenv("INTEGRATION") != "1", reason="requires local PostgreSQL and Next ERP"
)
client = TestClient(api.app)


def test_text_to_receipt():
    api.setup()
    mid = uuid4().hex
    m = dict(id=mid, body="2 cases dock tuna", channel="text", customer="C01")
    r = client.post("/messages", json=m).json()
    assert r["draft"]["lines"][0]["sku"] == "DL001", r
    line = dict(sku="DL001", qty=2, unit="case")
    result = client.post(
        f"/messages/{mid}/approve", json=dict(intent="new", lines=[line])
    ).json()
    assert result["state"] == "posted", result
    assert client.post("/messages", json=m).json()["state"] == "posted"
    assert client.post("/messages", json={**m, "body": "changed"}).status_code == 409
    with api.db() as c:
        assert c.execute(
            "SELECT lines FROM orders WHERE id=%s", ("PO-" + mid,)
        ).fetchall() == [{"lines": [line]}]
        assert (
            c.execute(
                "SELECT count(*) AS n FROM receipts WHERE id=%s", (mid,)
            ).fetchone()["n"]
            == 1
        )


def send(text):
    key = uuid4().hex
    return client.post(
        "/messages", json=dict(id=key, customer="C01", body=text, channel="WhatsApp")
    ).json()


def test_approval_replay_change_cancel_and_stale_version():
    api.setup()
    phrase = "buyer special " + uuid4().hex
    r = send("3 cases " + phrase)
    assert r["state"] == "review"
    key = r["id"]
    line = dict(sku="DL004", unit="case", qty=3, source=0)
    url = f"/messages/{key}/approve"
    assert (
        client.post(
            url, json=dict(intent="new", lines=[dict(line, sku="FAKE")])
        ).status_code
        == 422
    )
    saved = client.post(url, json=dict(intent="new", lines=[line])).json()
    assert saved["state"] == "posted"
    assert send("2 cases " + phrase)["draft"]["lines"][0]["sku"] == "DL004"
    # Replay a lost successful response straight to the ERP.
    response = api.httpx.post(
        os.getenv("ERP_URL", "http://127.0.0.1:3000/api/erp"),
        headers={"Authorization": "Bearer " + os.getenv("ERP_TOKEN", "demo-local")},
        json=saved["approval"],
    )
    assert response.json()["version"] == 1
    target = "PO-" + key
    revision = send("change " + target + " to 4 cases dock tuna")
    data = dict(
        intent="change",
        lines=[dict(sku="DL001", qty=4, unit="case")],
        target=target,
        version=1,
    )
    assert (
        client.post("/messages/" + revision["id"] + "/approve", json=data).json()[
            "state"
        ]
        == "posted"
    )
    cancel = send("cancel " + target)
    path = "/messages/" + cancel["id"] + "/approve"
    request = dict(intent="cancel", lines=[], target=target, version=1)
    assert client.post(path, json=request).status_code == 409
    assert client.post(path, json={**request, "version": 2}).json()["state"] == "posted"
    with api.db() as c:
        assert c.execute(
            "SELECT version,cancelled FROM orders WHERE id=%s", (target,)
        ).fetchone() == dict(version=3, cancelled=True)


def test_model_and_erp_outage(monkeypatch):
    api.setup()
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    monkeypatch.setenv("LLM_URL", "http://127.0.0.1:1/unreachable")
    m = send("2 cases dock tuna")
    assert m["state"] == "parse_error"
    base = "/messages/" + m["id"]
    monkeypatch.setenv("LLM_PROVIDER", "rules")
    assert client.post(base + "/retry").json()["state"] == "ready"
    with monkeypatch.context() as mp:
        mp.setenv("ERP_URL", "http://127.0.0.1:1/unreachable")
        approval = dict(intent="new", lines=[dict(sku="DL001", qty=2, unit="case")])
        assert (
            client.post(base + "/approve", json=approval).json()["state"] == "erp_error"
        )
    assert client.post(base + "/reject").status_code == 409
    assert client.post(base + "/retry").json()["state"] == "posted"


def test_rejected_is_terminal():
    api.setup()
    base = "/messages/" + send("what time is delivery?")["id"]
    assert client.post(base + "/reject").json()["state"] == "rejected"
    assert client.post(base + "/retry").status_code == 409
