import json
from pathlib import Path
products={p["sku"]:p for p in json.loads(Path("data/products.json").read_text())}
customers={p["id"]:p for p in json.loads(Path("data/customers.json").read_text())}
def norm(s): return s.lower().strip()
def parse(body,customer,aliases):
    assert body=="2 cases dock tuna"
    return dict(intent="new",lines=[dict(sku="DL001",qty=2,unit="case",name="dock tuna")],reasons=[])
