import json
from pathlib import Path

from .api import Message, receive, setup

setup()
for row in json.loads(Path("data/dev.json").read_text(encoding="utf8"))[:10]:
    r = receive(Message.model_validate(row))
    print(r["id"], r["state"], r["error"] or "")
    if r["state"] == "parse_error":
        print("Check the model and embedding services before continuing.")
        break
