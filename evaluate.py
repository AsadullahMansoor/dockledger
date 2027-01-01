"""Score one frozen split; labels never enter agent inputs."""

import argparse
import json
import os
from collections import Counter
from pathlib import Path

from agent.engine import parse


def score(rows):
    c = Counter()
    for r in rows:
        g = r["gold"]
        c["messages"] += 1
        try:
            prediction = parse(r["body"], r["customer"])
        except Exception:
            c["errors"] += 1
            prediction = dict(intent="failed", lines=[], reasons=["error"])
        correct = prediction["intent"] == g["intent"]
        c["intent"] += correct
        if g["intent"] in ("new", "change", "cancel"):
            c["orders"] += 1
        full = correct and len(prediction["lines"]) == len(g["lines"])
        if g["review"] and not prediction["reasons"]:
            c["missed_review"] += 1
            full = False
        for i, l in enumerate(g["lines"]):
            p = prediction["lines"][i] if i < len(prediction["lines"]) else {}
            if l["sku"]:
                c["products"] += 1
                c["sku"] += p.get("sku") == l["sku"]
            if l["qty"] is not None:
                c["amounts"] += 1
                c["qty"] += p.get("qty") == l["qty"]
            full = full and all(p.get(k) == v for k, v in l.items())
        if prediction["intent"] == "new" and not prediction["reasons"]:
            c["ready"] += 1
            for i, p in enumerate(prediction["lines"]):
                if (
                    i >= len(g["lines"])
                    or any(p.get(k) != v for k, v in g["lines"][i].items())
                    or not correct
                ):
                    c["unsafe_lines"] += 1
        if g["intent"] != "other":
            c["full"] += full and prediction.get("target") == g["target"]

    def metric(a, b):
        return {
            "correct": c[a],
            "total": c[b],
            "percent": round(100 * c[a] / max(c[b], 1), 2),
        }

    return dict(
        provider=os.getenv("LLM_PROVIDER", "ollama"),
        embeddings=os.getenv("EMBEDDINGS", "on"),
        intent=metric("intent", "messages"),
        sku=metric("sku", "products"),
        quantity=metric("qty", "amounts"),
        fully_correct_orders=metric("full", "orders"),
        ready_messages=c["ready"],
        wrong_items_marked_ready=c["unsafe_lines"],
        required_review_missed=c["missed_review"],
        errors=c["errors"],
        automatically_written=0,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("split", choices=["dev", "holdout"], default="dev", nargs="?")
    args = parser.parse_args()
    rows = json.loads(Path("data", args.split + ".json").read_text(encoding="utf8"))
    print(json.dumps({"split": args.split, **score(rows)}, indent=2))
