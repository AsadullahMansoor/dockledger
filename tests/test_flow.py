import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from agent import api

pytestmark=pytest.mark.skipif(os.getenv("INTEGRATION")!="1",reason="requires local PostgreSQL and Next ERP")
client=TestClient(api.app)


def test_text_to_receipt():
    api.setup()
    mid=uuid4().hex
    m=dict(id=mid,body="2 cases dock tuna",channel="text",customer="C01")
    r=client.post("/messages",json=m).json()
    assert r["draft"]["lines"][0]["sku"]=="DL001", r
    line=dict(sku="DL001",qty=2,unit="case")
    result=client.post(f"/messages/{mid}/approve",json=dict(intent="new",lines=[line])).json()
    assert result["state"]=="posted",result
    assert client.post("/messages",json=m).json()["state"]=="posted"
    assert client.post("/messages",json={**m,"body":"changed"}).status_code==409
    with api.db() as c:
        assert c.execute("SELECT lines FROM orders WHERE id=%s",("PO-"+mid,)).fetchall()==[{"lines":[line]}]
        assert c.execute("SELECT count(*) AS n FROM receipts WHERE id=%s",(mid,)).fetchone()["n"]==1
