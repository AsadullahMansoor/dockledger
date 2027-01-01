"use client";
import { useEffect, useState } from "react";
import "./screen.css";
import { runDemo, resetDemo } from "./demo";
const hosted = process.env.NEXT_PUBLIC_DEMO === "1";

type Product = {
  sku: string;
  name: string;
  brand: string;
  pack: string;
  unit: string;
  price: number;
};
type Line = {
  sku: string | null;
  qty: number | null;
  unit: string | null;
  name?: string;
  source?: number;
  confidence?: string;
  candidates?: {
    sku: string;
    alias: boolean;
    history: boolean;
    lexical: number;
    semantic: number;
  }[];
};
export type Order = {
  id: string;
  customer: string;
  lines: Line[];
  version: number;
  cancelled: boolean;
  updated: string;
};
export type Draft = {
  intent: string;
  target: string | null;
  lines: Line[];
  reasons: string[];
  provider: string;
};
export type Message = {
  id: string;
  customer: string;
  body: string;
  channel: string;
  state: string;
  draft: Draft | null;
  approval: Draft | null;
  error: string | null;
  created: string;
};
export type Desk = {
  customers: { id: string; name: string }[];
  products: Product[];
  orders: Order[];
  inbox: Message[];
  receipts: { id: string; result: Order; payload: { intent: string } }[];
};
const api = process.env.NEXT_PUBLIC_AGENT_URL || "http://127.0.0.1:8000";
const money = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const human = (s: string) => s.replaceAll("_", " ");
const blank: Line = { sku: null, qty: 1, unit: null };
async function request(path: string, body?: unknown) {
  if (hosted) return runDemo(path, body);
  const r = await fetch(
    api + path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const value = await r.json();
  if (!r.ok)
    throw Error(
      typeof value.detail === "string"
        ? value.detail
        : "Check product, quantity and unit.",
    );
  return value;
}
export default function Home() {
  const [data, set] = useState<Desk>(),
    [id, pick] = useState(""),
    [page, go] = useState("Inbox");
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [query, search] = useState("");
  const [composing, compose] = useState(false),
    [text, write] = useState("2 cases Cape yellowfin tuna"),
    [buyer, account] = useState("C01");
  const [channel, via] = useState("text"),
    [ref, reference] = useState("");
  async function refresh() {
    try {
      const d: Desk = await request("/desk");
      set(d);
      fail("");
    } catch {
      fail(
        hosted
          ? "Could not load the demo. Check browser storage and refresh."
          : "Cannot connect to FastAPI. Check port 8000 and the PostgreSQL service.",
      );
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function act(path: string, body: unknown = {}) {
    wait(true);
    fail("");
    try {
      const v: Message = await request(path, body);
      pick(v.id);
      compose(false);
      search("");
      go("Inbox");
      if (path === "/messages") {
        reference("");
        write("");
      }
      await refresh();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Connection failed");
    } finally {
      wait(false);
    }
  }
  const names = Object.fromEntries(
    (data?.customers || []).map((c) => [c.id, c.name]),
  );
  const catalog = Object.fromEntries(
    (data?.products || []).map((p) => [p.sku, p]),
  );
  const inbox = data?.inbox || [];
  const rows = inbox.filter(
    (m) =>
      (page === "Inbox" || m.state === "review" || m.error) &&
      [m.body, m.id, names[m.customer], m.state]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const active = rows.find((r) => r.id === id) || rows[0];
  const attention = inbox.filter((m) => m.state === "review" || m.error).length;
  return (
    <>
      <header>
        <strong>
          <i>≋</i> DockLedger
        </strong>
        <nav>
          {["Inbox", "Review", "Orders"].map((x) => (
            <button
              key={x}
              onClick={() => {
                go(x);
                search("");
              }}
              aria-current={page === x}
            >
              {x} {x === "Review" ? attention : ""}
            </button>
          ))}
        </nav>
        <small>● &nbsp; SYNTHETIC DATA</small>
      </header>
      <main>
        <div className="bar">
          <div>
            <small>OPERATIONS &nbsp; / &nbsp; ORDER INTAKE</small>
            <h1>{page}</h1>
          </div>
          <div>
            <button disabled={busy} onClick={refresh}>
              Refresh
            </button>{" "}
            <button
              className="primary"
              disabled={busy || !data}
              onClick={() => {
                compose(!composing);
                if (!ref) reference(crypto.randomUUID());
              }}
            >
              {composing ? "Close" : "+ New message"}
            </button>
          </div>
        </div>
        {hosted && (
          <div className="demoNotice">
            <span>
              <b>Interactive demo</b> · Python rules · Synthetic data only ·
              Changes stay in this tab
            </span>
            <button
              disabled={busy}
              onClick={() => {
                resetDemo();
                location.reload();
              }}
            >
              Reset demo
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
        {composing && data && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act("/messages", {
                body: text,
                channel,
                customer: buyer,
                id: ref,
              });
            }}
          >
            <label>
              Buyer
              <select value={buyer} onChange={(e) => account(e.target.value)}>
                {data.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Source
              <select value={channel} onChange={(e) => via(e.target.value)}>
                {["text", "WhatsApp", "email"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Message ID
              <input
                value={ref}
                required
                pattern="[A-Za-z0-9_-]{1,64}"
                onChange={(e) => reference(e.target.value)}
              />
            </label>
            <label>
              Original text
              <textarea
                required
                value={text}
                maxLength={hosted ? 1000 : 4000}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            <button disabled={busy} className="primary">
              {busy ? "Processing…" : "Parse message"}
            </button>
          </form>
        )}
        {data && page === "Orders" && (
          <section className="history">
            <h2>ERP order history</h2>
            {data.orders.map((o) => (
              <article key={o.id}>
                <small>
                  {names[o.customer]} · {o.id} · v{o.version} ·{" "}
                  {o.cancelled ? "CANCELLED" : "OPEN"}
                </small>
                <Basket lines={o.lines} catalog={catalog} />
                {data.receipts
                  .filter((r) => r.result.id === o.id)
                  .map((r) => (
                    <details key={r.id}>
                      <summary>
                        {r.payload.intent} · v{r.result.version} · receipt{" "}
                        {r.id}
                      </summary>
                      <Basket lines={r.result.lines} catalog={catalog} />
                    </details>
                  ))}
              </article>
            ))}
          </section>
        )}
        {data && page !== "Orders" && (
          <div className="grid">
            <aside>
              <input
                placeholder="Search inbox"
                aria-label="Search inbox"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {rows.map((m) => (
                <button
                  className="row"
                  disabled={busy}
                  key={m.id}
                  aria-current={active?.id === m.id}
                  onClick={() => pick(m.id)}
                >
                  <b>{names[m.customer]}</b>
                  <span>{m.body}</span>
                  <small>
                    {m.channel} · <em className={m.state}>{human(m.state)}</em>
                  </small>
                </button>
              ))}
            </aside>
            {active ? (
              <>
                <section className="source">
                  <small>01 &nbsp; ORIGINAL MESSAGE</small>
                  <h2>{names[active.customer]}</h2>
                  <small>
                    {active.channel} ·{" "}
                    {new Date(active.created).toLocaleString()}
                  </small>
                  <blockquote>{active.body}</blockquote>
                  <code>{active.id}</code>
                  <h3>Recent orders</h3>
                  {data.orders
                    .filter((o) => o.customer === active.customer)
                    .slice(0, 4)
                    .map((o) => (
                      <article key={o.id}>
                        <small>
                          {o.id} · {o.cancelled ? "Closed" : "v" + o.version}
                        </small>
                        <Basket lines={o.lines} catalog={catalog} />
                      </article>
                    ))}
                </section>
                <Editor
                  key={active.id + active.state}
                  m={active}
                  data={data}
                  catalog={catalog}
                  act={act}
                  busy={busy}
                />
              </>
            ) : (
              <section>
                <h2>No matching messages</h2>
                <p>Use New message to try an order.</p>
              </section>
            )}
          </div>
        )}
      </main>
    </>
  );
}
type Catalog = Record<string, Product>;
function Basket({ lines, catalog }: { lines: Line[]; catalog: Catalog }) {
  return (
    <>
      {lines.map((l, i) => (
        <p key={i}>
          {l.qty} × {catalog[l.sku || ""]?.name} · {l.sku} ·{" "}
          {catalog[l.sku || ""]?.pack}
        </p>
      ))}
    </>
  );
}
function Editor({
  m,
  data,
  catalog,
  act,
  busy,
}: {
  m: Message;
  data: Desk;
  catalog: Catalog;
  act: (s: string, b?: unknown) => Promise<void>;
  busy: boolean;
}) {
  const d = m.approval || m.draft;
  const [intent, choose] = useState(d?.intent || "other");
  const [lines, edit] = useState<Line[]>(
    () => d?.lines.map((l, source) => ({ ...l, source })) || [],
  );
  const orders = data.orders.filter(
    (o) => !o.cancelled && o.customer === m.customer,
  );
  const [target, select] = useState(
    orders.find((o) => o.id === d?.target)?.id || "",
  );
  const order = orders.find((o) => o.id === target);
  const [confirmed, confirm] = useState(false);
  const open = ["ready", "review"].includes(m.state);
  const endpoint = "/messages/" + m.id + "/";
  function change(i: number, l: Partial<Line>) {
    edit(lines.map((line, j) => (j === i ? { ...line, ...l } : line)));
  }
  function product(i: number, sku: string) {
    change(i, { sku, unit: catalog[sku]?.unit || null });
  }
  const total = lines.reduce(
    (s, l) => s + (catalog[l.sku || ""]?.price || 0) * (l.qty || 0),
    0,
  );
  const valid =
    intent !== "other" &&
    (intent === "new" || (order && confirmed)) &&
    (intent === "cancel" ||
      (lines.length > 0 &&
        lines.every(
          (l) =>
            l.sku &&
            l.unit === catalog[l.sku].unit &&
            Number.isInteger(l.qty) &&
            Number(l.qty) > 0 &&
            Number(l.qty) <= 9999,
        )));
  function approve() {
    return act(endpoint + "approve", {
      intent,
      target: intent === "new" ? null : target,
      version: intent === "new" ? null : order?.version,
      lines:
        intent === "cancel"
          ? []
          : lines.map(({ sku, qty, unit, source }) => ({
              sku,
              qty,
              unit,
              source,
            })),
    });
  }
  return (
    <section>
      <small>
        02 &nbsp; ORDER REVIEW &nbsp; / &nbsp;{" "}
        {d?.provider || m.draft?.provider}
      </small>
      <h2>
        <em className={m.state}>{human(m.state)}</em>
      </h2>
      {m.error && <p className="warn">{m.error}</p>}
      {["parse_error", "posting", "erp_error", "received"].includes(
        m.state,
      ) && (
        <button disabled={busy} onClick={() => act(endpoint + "retry")}>
          Retry {m.approval ? "ERP write" : "extraction"}
        </button>
      )}
      {open &&
        d?.reasons.map((s) => (
          <p className="warn" key={s}>
            {s}
          </p>
        ))}
      {open ? (
        <>
          <fieldset disabled={busy}>
            <label>
              Intent
              <select
                value={intent}
                onChange={(e) => {
                  choose(e.target.value);
                  confirm(false);
                }}
              >
                {["new", "change", "cancel", "other"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            {["change", "cancel"].includes(intent) && (
              <>
                <label>
                  Open order
                  <select
                    value={target}
                    onChange={(e) => {
                      select(e.target.value);
                      confirm(false);
                    }}
                  >
                    <option value="">Select order</option>
                    {orders.map((o) => (
                      <option value={o.id} key={o.id}>
                        {o.id} · v{o.version}
                      </option>
                    ))}
                  </select>
                </label>
                {order && <Basket lines={order.lines} catalog={catalog} />}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  {intent === "cancel"
                    ? "Cancel this entire order"
                    : "Replace the entire basket with the lines below"}
                </label>
              </>
            )}
            {["change", "new"].includes(intent) && (
              <>
                {lines.map((l, i) => (
                  <article key={i}>
                    <div className="bar">
                      <b>{l.name || "Manual line"}</b>
                      <small>{l.confidence}</small>
                      <button
                        aria-label={"Remove line " + (i + 1)}
                        onClick={() => edit(lines.filter((_, j) => j !== i))}
                      >
                        ×
                      </button>
                    </div>
                    <label>
                      Product &amp; pack
                      <select
                        value={l.sku || ""}
                        onChange={(e) => product(i, e.target.value)}
                      >
                        <option value="">Choose a product</option>
                        {data.products.map((p) => (
                          <option key={p.sku} value={p.sku}>
                            {p.sku} · {p.brand} {p.name} · {p.pack} / {p.unit}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="pair">
                      <label>
                        Quantity
                        <input
                          type="number"
                          min="1"
                          max="9999"
                          value={l.qty ?? ""}
                          onChange={(e) =>
                            change(i, {
                              qty: e.target.value
                                ? Number(e.target.value)
                                : null,
                            })
                          }
                        />
                      </label>
                      <label>
                        Unit
                        <select
                          value={l.unit || ""}
                          onChange={(e) => change(i, { unit: e.target.value })}
                        >
                          <option value="">Check unit</option>
                          <option>case</option>
                          <option>bag</option>
                        </select>
                      </label>
                    </div>
                    {l.sku && l.unit !== catalog[l.sku].unit && (
                      <p className="warn">
                        Sold by {catalog[l.sku].unit}. Confirm conversion with
                        buyer.
                      </p>
                    )}
                    {l.candidates && (
                      <details open={l.confidence === "check"}>
                        <summary>Top matches · choose to correct</summary>
                        {l.candidates.map((c) => (
                          <button
                            key={c.sku}
                            className="candidate"
                            onClick={() => product(i, c.sku)}
                          >
                            {c.sku} · {catalog[c.sku].brand}{" "}
                            {catalog[c.sku].name} · {catalog[c.sku].pack}
                            <small>
                              {c.alias ? "Buyer alias · " : ""}
                              {c.history ? "Ordered before · " : ""}word{" "}
                              {Math.round(100 * c.lexical)}% · vector{" "}
                              {c.semantic}
                            </small>
                          </button>
                        ))}
                      </details>
                    )}
                  </article>
                ))}
                <div className="bar">
                  <button onClick={() => edit([...lines, blank])}>
                    + Add line
                  </button>
                  <b>{money(total)}</b>
                </div>
                <p>Product corrections teach this buyer’s aliases.</p>
              </>
            )}
          </fieldset>
        </>
      ) : (
        d && (
          <>
            <h3>
              {d.intent} {d.target}
            </h3>
            <Basket lines={lines} catalog={catalog} />
          </>
        )
      )}
      <footer>
        {(open || m.state === "parse_error") && (
          <button disabled={busy} onClick={() => act(endpoint + "reject")}>
            Reject
          </button>
        )}
        {open && (
          <button
            disabled={!valid || busy}
            className="primary"
            onClick={approve}
          >
            {busy
              ? "Working…"
              : intent === "cancel"
                ? "Approve cancellation"
                : "Approve to ERP"}
          </button>
        )}
      </footer>
    </section>
  );
}
