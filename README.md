# DockLedger

[**Open the live demo ↗**](https://dockledger-umber.vercel.app) · Start with the Pier Nine WhatsApp order. Pick DL004, approve, then check **History** for the approved order.

The public Vercel demo uses the same Python catalog matcher in rules mode and a stateless Next.js mock ERP. Drafts, corrections and receipts live in the current tab's session storage. Close the tab to end that session. Text goes to the Python function for processing, so use synthetic data only. There is no shared database, Ollama or embedding service on the public site. The local setup below runs the full stack.

To verify the deployment with Node 24, run `node scripts/check-deployment.mjs https://dockledger-umber.vercel.app`. This exercises the client session logic against the live API routes using disposable synthetic data.

**Two cases of ahi. Which two?** A sales rep can order ten pounds of yellowfin in two five-pound bags or five two-pound bags. The weight matches. The inventory codes differ. DockLedger asks a person which pack goes on the truck, remembers their correction for that buyer, and writes an approved order once.

A local food-distribution order desk built with Python, FastAPI, PostgreSQL and Next.js. **All messages, buyers, catalog entries, prices and orders are synthetic.** No real customer systems or paid API keys required.

[Try the replay](#three-minute-walkthrough) · [Inspect the matcher](agent/engine.py) · [Read the ERP transaction](app/api/erp/route.ts) · [Check the results](#evaluation)

## Three-minute walkthrough

Open [the demo inbox](https://dockledger-umber.vercel.app) or [the local desk](http://127.0.0.1:3000) after startup.

1. In the demo, open the Pier Nine WhatsApp order. The total is partial because the pack is unknown. Open the product selector on the flagged line. Its first group shows the three closest matches.
2. Compare DL001 (2 × 5 lb) and DL004 (5 × 2 lb). Suppose the buyer confirms the latter. Select DL004. Check the recalculated total, choose **Approve order**, then expand the new order in **History**.
3. Arrow keys move between orders. Enter opens a focused inbox row. On the focused order, Enter approves a clear draft. Text fields and selectors keep their native keyboard behavior. Review warnings, cancellations and replacements require manual attention.
4. From the [local FastAPI docs](http://127.0.0.1:8000/docs), send synthetic text via `POST /messages`. Repeating a channel, customer, message and ID returns the existing record. Use a new ID to try a learned alias. A different buyer has its own vocabulary.

### Review screen checks

The [browser tests](tests/review.spec.ts) cover the 1440px and 390px layouts, WCAG A/AA rules in axe, editing, blocked approvals, keyboard navigation and the history receipt. Run from the project root with Node 24. Each test gets a fresh browser context. These are automated checks, not a certification of WCAG conformance.

```sh
npx playwright install chromium
DOCK_URL=https://dockledger-umber.vercel.app npx playwright test tests/review.spec.ts --workers=1
```

| Screen | Desktop | Mobile |
|---|---|---|
| Inbox | [1440px](screenshots/inbox-1440.png) | [390px](screenshots/inbox-390.png) |
| Order review | [1440px](screenshots/order-1440.png) | [390px](screenshots/order-390.png) |
| History | [1440px](screenshots/history-1440.png) | [390px](screenshots/history-390.png) |

For a terminal demo, use the deterministic mode below and run `python scripts/trace.py`. It simulates one reviewer selection, writes a synthetic order, replays it, then tests the learned phrase on two buyers. Example from the local run:

```text
Received 3 cases counter special trace-09c17d5bcb -> review
Simulated reviewer confirms Cape yellowfin, five 2 lb bags.
Replay: posted
One order and one receipt. [{'qty': 3, 'sku': 'DL004', 'unit': 'case'}]
C02 ready DL004
C03 review None
```

## Start locally

Use Python 3.12, Node 22 or 24, npm, Docker with Compose v2 and, for default model mode, [Ollama](https://ollama.com/). Run commands from the project root. Commands use a POSIX shell. In PowerShell activate with `.venv\Scripts\Activate.ps1`, and replace `export NAME=value` with `$env:NAME='value'`. Keep all services on loopback.

```sh
git clone https://github.com/AsadullahMansoor/dockledger.git
cd dockledger
docker compose up -d --wait db
npm ci
python -m venv .venv
source .venv/bin/activate
```

Choose **one** setup in your activated Python shell.

**Default · Ollama + MiniLM.** Start the Ollama desktop app or run `ollama serve` in a separate terminal if it is not already listening. Allow several GB for local model and Python dependencies. The first extraction also downloads the public MiniLM weights.

```sh
pip install -r requirements-ml.txt
ollama pull qwen2.5:3b
```

**Quick demo · CPU rules only.** This path skips both model downloads. Keep these variables set for seeding, serving and evaluating. For a middle option, install requirements-ml.txt, set LLM_PROVIDER to rules and leave EMBEDDINGS on.

```sh
pip install -r requirements.txt
export LLM_PROVIDER=rules
export EMBEDDINGS=off
```

**Start the desk** in that same shell. Seeding creates tables, adds historical orders and processes ten development messages. It is safe to run again. Use `python -m agent.api` in place of seed for an empty inbox.

```sh
python -m agent.seed
python -m uvicorn agent.api:app --host 127.0.0.1 --port 8000
```

In another terminal at the repository root:

```sh
npm run dev -- --hostname 127.0.0.1
```

Open [Next.js](http://127.0.0.1:3000) and [FastAPI docs](http://127.0.0.1:8000/docs). Stop the processes with Ctrl+C, then `docker compose down`. PostgreSQL data persists in the Compose volume. For a model outage, check the service, restart FastAPI if its environment changed and use **Retry extraction**. Previously processed IDs retain their drafts across mode changes. Use new IDs or a fresh database for comparisons.

## Architecture

```mermaid
flowchart LR
  U[Next.js inbox] -->|message + stable ID| F[FastAPI]
  F --> Q[Buyer aliases + history + lexical and MiniLM retrieval]
  Q --> L[Ollama structured extraction]
  L --> V[Schema + source and ambiguity checks]
  V -->|draft, evidence, reasons| U
  U -->|human approval| A[FastAPI approval snapshot]
  A -->|HTTP retry| E[Next.js mock ERP]
  E -->|transaction| P[(PostgreSQL orders + receipts)]
  F <--> P
```

- **Evidence before generation.** Candidate retrieval combines normalized aliases, RapidFuzz character similarity, shared words, MiniLM cosine similarity, buyer history and selling unit. Top-three product records enter the JSON prompt as evidence. The model has no write tools. The output schema only admits names, quantities, units and an intent. The application assigns every SKU from the catalog.
- **Abstention.** The agent compares extraction with an independent text pass. Unrecognized source names are discarded. Close lexical matches, approximate spelling, missing quantities, unit conflicts, amendments and cancellations raise review flags. Common instruction-like strings are isolated before model invocation. Names and scores are evidence, never executable instructions. Guardrails reduce risk but cannot guarantee perfect classification.
- **Operator control.** Ready means no detected uncertainty. All writes still need approval. Other messages can be rejected or manually recategorized. The reviewer can change lines, inspect the original, and choose an open target. The server validates the buyer, SKU, quantity, unit, target and version. Corrections tied to an extracted phrase teach a customer alias at approval time, even if the ERP later needs a retry.
- **Idempotency.** The upstream ID is globally unique. The same ID with altered content yields HTTP 409. Approval persists before HTTP. The ERP checks the matching snapshot under a row lock and commits the order and receipt in one transaction. A retry after a lost response returns the stored receipt. Stale revisions require new review. Model and ERP transport failures receive up to three attempts with backoff. A durable error appears in the inbox and the operator can retry.
- **History.** The synthetic fixture has two prior baskets per account. “Last week” refers to the fixed seven-day reference basket. Live revisions and cancellations appear separately in the order timeline.

### Configuration

Set environment variables before starting the affected service. Python reads the shell environment directly.

| Variable | Default / behavior |
|---|---|
| LLM_PROVIDER | `ollama`, `openai-compatible` or `rules` |
| LLM_MODEL | `qwen2.5:3b` |
| LLM_URL | `http://127.0.0.1:11434/api/chat` for Ollama. Supply a full chat-completions URL for a compatible provider with JSON schema support. |
| LLM_KEY, LLM_TIMEOUT | Optional bearer token, 45 seconds per request. Remote providers receive message and shortlist data. |
| EMBEDDINGS, EMBED_MODEL | `on` / `off`, `sentence-transformers/all-MiniLM-L6-v2` |
| DATABASE_URL | Both services use `postgresql://dock:dock@127.0.0.1:55432/dock` |
| ERP_URL, ERP_TOKEN | `http://127.0.0.1:3000/api/erp`, `demo-local` shared across services |
| ERP_FAIL | Set to `1` on Next.js to simulate a temporary 503. Unset and restart before retry. |
| NEXT_PUBLIC_AGENT_URL | Browser to FastAPI, default `http://127.0.0.1:8000` |

## Evaluation

[Generator](scripts/fixtures.py) · [Development set](data/dev.json) · [Held-out set](data/holdout.json) · [Raw reports](reports)

200 SKUs across 50 product families, 10 accounts, 80 labeled messages in email, text and WhatsApp formats. A fixed shuffle (seed 86152) separated 50 development examples and 30 final examples before scoring. Unit and target annotations were completed before final evaluation. Labels are never passed to the matcher. The same frozen logic was used for both final runs. No tuning on final scores.

| Run | Intent | SKU | Quantity | Full orders | Wrong lines marked ready |
|---|---:|---:|---:|---:|---:|
| Development, rules | 50/50 | 46/46 | 47/47 | 46/46 | 0 |
| Development, rules + MiniLM | 50/50 | 46/46 | 47/47 | 46/46 | 0 |
| Held out, rules | 30/30 | 28/28 | 29/29 | 28/28 | 0 |
| Held out, rules + MiniLM | 30/30 | 28/28 | 29/29 | 28/28 | 0 |

**Interpretation.** In the MiniLM final run, 20 messages were marked ready and 10 required review. No writes occur during evaluation. The table measures incorrect proposed lines that would pass the confidence gate, in addition to the mandatory human gate. SKU and quantity denominators exclude unknown labels. Full-order accuracy excludes non-orders and requires matching intent, ordered lines including nulls and units, explicit target, and any required review. Extra reviews are permitted. Scoring measures extraction before correction, not the ERP outcome.

These are small, author-generated regression cases with shared vocabulary, patterns and known catalog entries. The split is held out from evaluation during development, not independently blind. Perfect scores here cannot estimate performance on a new distributor. MiniLM gave no measurable lift on this sample. The Ollama adapter was tested with simulated responses and an unreachable endpoint. No live Ollama score is claimed.

```sh
# Activate the venv and select the mode as above. No DB needed for unit tests or eval.
python -m pytest -q tests/test_engine.py
python evaluate.py dev
python evaluate.py holdout
npm run check
npm run build

# With PostgreSQL and Next running, use a disposable synthetic DB.
# These tests create persistent synthetic orders, aliases and receipts.
export LLM_PROVIDER=rules
export EMBEDDINGS=off
export INTEGRATION=1
python -m pytest -q
```

## Decisions and limits

- The detailed distributor brief determines the domain. A bookstore would need different catalog fields, units, vocabulary and fixtures.
- English text only. Channels are labels on pasted messages, without real inbox connectors. Prices are synthetic USD per selling unit. Whole quantities only. Commercial catch weights and partial shipment rules are out of scope.
- Distinct upstream IDs are distinct requests. Two channels repeating a real-world PO under different IDs still need human reconciliation. Alias updates are last-write-wins within a customer. The demo has no accounts or tenant isolation. Do not expose the services or use live personal data.
- “Same as last week” uses a static history snapshot. Edits are explicit full replacements, never implicit partial patches. A person must confirm omissions. Mixed intents, negation, multiline prose, unusual dates and unfamiliar units can defeat the simple parser. Similarity scores are ranking features, not calibrated probabilities.
- This is a synchronous local prototype. Production would need authenticated reviewers, monitored durable workers, an alias audit trail, real customer holdouts and versioned catalog snapshots. No voicemail, fax, OCR or external ERP.
- Local verification used PostgreSQL 19 on loopback because Docker was unavailable. Compose specifies PostgreSQL 17. The database and API tests used real transactions, and the model-failure tests used controlled endpoints. The default Compose and Ollama combination has not been run here.
