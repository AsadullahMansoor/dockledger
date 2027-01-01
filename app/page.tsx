"use client";
import { useEffect, useState, useRef, useLayoutEffect } from "react";
import "@fontsource-variable/inter";
import "./screen.css";
import { runDemo } from "./demo";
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
type View = "Inbox" | "Order" | "History";
type Catalog = Record<string, Product>;
type Edit = {
  intent: string;
  lines: Line[];
  target: string;
  confirmed: boolean;
};
const strokes = {
  inbox: "M3 13 6 5h12l3 8v6H3z M3 13h5l2 3h4l2-3h5",
  history: "M3 5v5h5 M3 10a9 9 0 1 1 1 7 M12 7v5l3 2",
  email: "M3 5h18v14H3z M3 6l9 7 9-7",
  text: "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-6 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M8 9h8M8 12h5",
  WhatsApp:
    "M4 16a9 9 0 1 1 4 4l-5 1z M9 8c-1 1 0 3 2 5s4 3 5 2l-2-2-1 1-3-3 1-1z",
  next: "M9 6l6 6-6 6",
  prev: "M15 6l-6 6 6 6",
  down: "M6 9l6 6 6-6",
  up: "M6 15l6-6 6 6",
  back: "M20 12H4m6-6-6 6 6 6",
  check: "m5 12 4 4L19 6",
  remove: "M6 6l12 12M18 6 6 18",
  plus: "M5 12h14m-7-7v14",
  box: "M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5",
  alert: "M12 3 2 20h20z M12 9v4m0 3v.3",
  arrow: "M20 5v10H4m5-5-5 5 5 5",
};
function Icon({ name }: { name: keyof typeof strokes }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={strokes[name]} />
    </svg>
  );
}
const channelIcon = (s: string) =>
  s === "WhatsApp" ? "WhatsApp" : s === "email" ? "email" : "text";
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const clock = (s: string) =>
  new Date(s).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
const day = (s: string) =>
  new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const cost = (l: Line, p: Catalog) =>
  (Math.round((p[l.sku || ""]?.price || 0) * 100) * (l.qty || 0)) / 100;
const sum = (lines: Line[], p: Catalog) =>
  lines.reduce((s, l) => s + cost(l, p), 0);
const prodLabel = (p: Product) =>
  p.brand + " " + p.name + " · " + p.pack + " / " + p.unit + " · " + p.sku;
function Hero({
  label,
  value,
  children,
}: {
  label: string;
  value: string | number;
  children?: React.ReactNode;
}) {
  return (
    <div className="hero">
      <h1>
        <span className="big">{value}</span>
        <span>{label}</span>
      </h1>
      {children}
    </div>
  );
}
function Flag({ children }: { children: React.ReactNode }) {
  return (
    <span className="flag">
      <i />
      {children}
    </span>
  );
}
function Empty({ children }: { children: React.ReactNode }) {
  return <div className="glass empty">{children}</div>;
}

function toEdit(m: Message): Edit {
  const d = m.approval || m.draft;
  return {
    intent: d?.intent || "other",
    target: d?.target || "",
    confirmed: false,
    lines: (d?.lines || []).map((l, source) => ({ ...l, source })),
  };
}
function issue(l: Line, cat: Catalog, lines: Line[], reasons: string[]) {
  const p = cat[l.sku || ""];
  if (!p) {
    const packs = (l.candidates || []).filter((c) => c.lexical === 1);
    return packs.length > 1
      ? "Multiple packs match. Choose a pack."
      : "Choose a matching product.";
  }
  if (lines.some((other) => other !== l && other.sku === l.sku))
    return "Combine duplicate products.";
  if (!Number.isInteger(l.qty) || !l.qty || l.qty < 1 || l.qty > 9999)
    return "Enter a quantity from 1 to 9,999.";
  if (l.unit !== p.unit) return "Confirm the unit. Sold by " + p.unit + ".";
  if (
    l.confidence === "check" &&
    reasons.some((r) => r.startsWith(l.name + " — Approximate"))
  )
    return "Approximate spelling. Confirm the product.";
  return "";
}

export default function Home() {
  const [data, setData] = useState<Desk>(),
    [page, go] = useState<View>("Inbox"),
    [focus, pick] = useState("");
  const [edits, save] = useState<Record<string, Edit>>({}),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const lock = useRef(false),
    pane = useRef<HTMLElement>(null);
  const rows =
    data?.inbox.filter((m) => !["posted", "rejected"].includes(m.state)) || [];
  const orders = data?.orders || [];
  const idx = Math.max(
    0,
    rows.findIndex((m) => m.id === focus),
  );
  const active = rows[idx];
  const names = Object.fromEntries(
    (data?.customers || []).map((c) => [c.id, c.name]),
  );
  const catalog: Catalog = Object.fromEntries(
    (data?.products || []).map((p) => [p.sku, p]),
  );
  async function refresh() {
    fail("");
    try {
      setData(await request("/desk"));
    } catch {
      fail("The inbox couldn’t load. Check your connection and try again.");
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  function move(next: View, id = "") {
    if (lock.current) return;
    fail("");
    go(next);
    pick(id);
  }
  useLayoutEffect(() => {
    document.title = page + " · DockLedger";
    if (page === "Order") pane.current?.focus({ preventScroll: true });
    if (page === "Inbox" && focus)
      document.getElementById("row-" + focus)?.focus({ preventScroll: true });
    if (page === "Inbox" && focus)
      document
        .getElementById("row-" + focus)
        ?.scrollIntoView({ block: "nearest" });
    else window.scrollTo(0, 0);
  }, [page, focus]);
  async function decide(
    action: "approve" | "reject" | "retry",
    body?: unknown,
  ) {
    if (lock.current || !active) return;
    lock.current = true;
    wait(true);
    fail("");
    try {
      const msg: Message = await request(
        "/messages/" + active.id + "/" + action,
        body || {},
      );
      const next: Desk = await request("/desk");
      setData(next);
      save((prev) => {
        const copy = { ...prev };
        delete copy[active.id];
        return copy;
      });
      if (["posted", "rejected"].includes(msg.state)) {
        const nextId = (rows[idx + 1] || rows[idx - 1])?.id || "";
        pick(nextId);
        go("Inbox");
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Couldn’t save. Try again.");
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  useLayoutEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        lock.current
      )
        return;
      const el = e.target as HTMLElement;
      if (el.closest("input,select,textarea,[contenteditable=true]")) return;
      const direction =
        e.key === "ArrowUp" || e.key === "ArrowLeft"
          ? -1
          : e.key === "ArrowDown" || e.key === "ArrowRight"
            ? 1
            : 0;
      if (!direction) return;
      const list = page === "History" ? orders : rows;
      if (!list.length) return;
      const index = list.findIndex(
        (r) => "row-" + r.id === document.activeElement?.id,
      );
      const from = page === "Order" ? idx : index;
      const destination =
        list[Math.min(list.length - 1, Math.max(0, from + direction))];
      e.preventDefault();
      if (page === "Order") {
        move("Order", destination.id);
        pane.current?.focus({ preventScroll: true });
      } else document.getElementById("row-" + destination.id)?.focus();
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  return (
    <>
      <header>
        <div className="wrap top">
          <div className="brand">
            <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <path
                fill="currentColor"
                d="M3 8 16 1l13 7-13 7zM3 12l13 7 13-7v5l-13 7-13-7z"
              />
              <path fill="#F1BB79" d="M3 21l13 7 13-7v4L16 32 3 25z" />
            </svg>
            <span>DockLedger</span>
          </div>
          <nav aria-label="Workspace">
            {(["Inbox", "History"] as const).map((v) => (
              <button
                key={v}
                disabled={busy}
                aria-current={
                  page === v || (page === "Order" && v === "Inbox")
                    ? "page"
                    : undefined
                }
                onClick={() => move(v)}
              >
                <Icon name={v === "Inbox" ? "inbox" : "history"} />
                {v}
              </button>
            ))}
          </nav>
          <span className="environment caption">
            {hosted ? "Synthetic demo" : "Synthetic data"}
          </span>
        </div>
      </header>
      <main className="wrap">
        {error && (
          <div role="alert" className="glass error">
            <Icon name="alert" />
            {error}
            {!data && <button onClick={refresh}>Retry</button>}
          </div>
        )}
        {!data && !error && (
          <div role="status" className="glass empty">
            <span className="spinner" />
            Loading orders…
          </div>
        )}
        {data && page === "Inbox" && (
          <>
            <Hero
              label="Orders needing review"
              value={rows.filter((m) => m.state !== "ready").length}
            >
              <div className="keys caption">
                <Icon name="up" />
                <Icon name="down" />
                Navigate <Icon name="arrow" />
                Open
              </div>
            </Hero>
            {!rows.length ? (
              <Empty>All caught up. No orders to review.</Empty>
            ) : (
              <section className="glass list" aria-label="Inbox">
                <div className="grid inbox captions caption">
                  <span>Customer</span>
                  <span>Message</span>
                  <span>Status</span>
                  <span>Received</span>
                </div>
                {rows.map((m) => (
                  <button
                    id={"row-" + m.id}
                    className="grid inbox row"
                    key={m.id}
                    onClick={() => move("Order", m.id)}
                  >
                    <span className="identity">
                      <span className="circle">
                        <Icon name={channelIcon(m.channel)} />
                      </span>
                      <span className="who">
                        {names[m.customer]}
                        <span className="caption">{title(m.channel)}</span>
                      </span>
                    </span>
                    <span className="excerpt">{m.body}</span>
                    <span
                      className={
                        "pill " + (m.state === "ready" ? "ok" : "attention")
                      }
                    >
                      <i />
                      {m.error
                        ? "Error"
                        : m.state === "ready"
                          ? "Ready"
                          : "Review"}
                    </span>
                    <time className="caption">{clock(m.created)}</time>
                    <Icon name="next" />
                  </button>
                ))}
              </section>
            )}
          </>
        )}
        {data && page === "History" && (
          <>
            <Hero
              label="Approved orders"
              value={orders.filter((o) => !o.cancelled).length}
            />
            {orders.length === 0 ? (
              <Empty>No approved orders yet.</Empty>
            ) : (
              <section className="glass list" aria-label="Order history">
                <div className="grid history captions caption">
                  <span>Customer</span>
                  <span>Order</span>
                  <span>Date</span>
                  <span>Status</span>
                  <span>Total</span>
                </div>
                {orders.map((o) => (
                  <details key={o.id}>
                    <summary className="grid history row" id={"row-" + o.id}>
                      <span className="identity">
                        <span className="circle">
                          <Icon name="box" />
                        </span>
                        <span className="who">{names[o.customer]}</span>
                      </span>
                      <span className="caption code">{o.id}</span>
                      <time className="caption">{day(o.updated)}</time>
                      <span className={"pill " + (o.cancelled ? "" : "ok")}>
                        <i />
                        {o.cancelled ? "Cancelled" : "Approved"}
                      </span>
                      <span className="price">
                        {money(sum(o.lines, catalog))}
                      </span>
                      <Icon name="down" />
                    </summary>
                    <Basket lines={o.lines} catalog={catalog} />
                  </details>
                ))}
              </section>
            )}
          </>
        )}
        {data && page === "Order" && active && (
          <OrderDesk
            key={active.id}
            m={active}
            name={names[active.customer]}
            refEl={pane}
            data={data}
            catalog={catalog}
            edit={edits[active.id] || toEdit(active)}
            set={(patch) =>
              save((prev) => ({
                ...prev,
                [active.id]: {
                  ...(prev[active.id] || toEdit(active)),
                  ...patch,
                },
              }))
            }
            decide={decide}
            busy={busy}
            back={() => move("Inbox", active.id)}
            idx={idx}
            count={rows.length}
            navigate={(dir) => move("Order", rows[idx + dir].id)}
          />
        )}
      </main>
    </>
  );
}
function Basket({ lines, catalog }: { lines: Line[]; catalog: Catalog }) {
  return (
    <div className="basket">
      {lines.map((l, i) => {
        const p = catalog[l.sku || ""];
        return (
          <div key={i}>
            <span>
              {l.qty} × {p?.name || l.name}
              <span className="caption">
                {p?.brand} · {p?.pack} · {l.sku}
              </span>
            </span>
            <span>{money(cost(l, catalog))}</span>
          </div>
        );
      })}
    </div>
  );
}

function OrderDesk({
  m,
  name,
  refEl,
  data,
  catalog,
  edit,
  set,
  decide,
  busy,
  back,
  idx,
  count,
  navigate,
}: {
  m: Message;
  name: string;
  refEl: React.RefObject<HTMLElement | null>;
  data: Desk;
  catalog: Catalog;
  edit: Edit;
  set: (e: Partial<Edit>) => void;
  decide: (a: "approve" | "reject" | "retry", body?: unknown) => void;
  busy: boolean;
  back: () => void;
  idx: number;
  count: number;
  navigate: (d: number) => void;
}) {
  const { intent, lines, target, confirmed } = edit;
  const open = ["ready", "review"].includes(m.state);
  const prior = data.orders.filter(
    (o) => o.customer === m.customer && !o.cancelled,
  );
  const order = prior.find((o) => o.id === target);
  const cancel = intent === "cancel";
  const needsTarget = cancel || intent === "change";
  const reasons = m.draft?.reasons || [];
  const notes = reasons.filter(
    (r) => !r.includes(" — ") && !r.startsWith("Confirm intent"),
  );
  const flags = lines.map((l) => issue(l, catalog, lines, reasons));
  const partial = !cancel && lines.some((l) => !l.sku || !l.qty);
  const valid =
    open &&
    !busy &&
    intent !== "other" &&
    (!needsTarget || (!!order && confirmed)) &&
    (cancel || (lines.length > 0 && !flags.some(Boolean)));
  const shortcut =
    valid && !needsTarget && !notes.length && !flags.some(Boolean);
  function approve() {
    if (!valid) return;
    decide("approve", {
      intent,
      target: needsTarget ? target : null,
      version: needsTarget ? order?.version : null,
      lines: cancel
        ? []
        : lines.map(({ sku, qty, unit, source }) => ({
            sku,
            qty,
            unit,
            source,
          })),
    });
  }
  function update(index: number, patch: Partial<Line>) {
    set({
      lines: lines.map((l, i) => (i === index ? { ...l, ...patch } : l)),
      confirmed: false,
    });
  }
  return (
    <article
      tabIndex={-1}
      aria-label={"Review order for " + name}
      ref={refEl}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) {
          e.preventDefault();
          if (
            shortcut &&
            !e.repeat &&
            !e.altKey &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.shiftKey
          )
            approve();
        }
      }}
    >
      <Hero
        value={money(cancel ? 0 : sum(lines, catalog))}
        label={partial ? "Order total · partial" : "Order total"}
      >
        <div className="paging">
          <button
            aria-label="Back to inbox"
            className="circle"
            disabled={busy}
            onClick={back}
          >
            <Icon name="back" />
          </button>
          <span className="caption">
            {idx + 1} of {count}
          </span>
          <button
            aria-label="Previous order"
            className="circle"
            disabled={busy || idx === 0}
            onClick={() => navigate(-1)}
          >
            <Icon name="prev" />
          </button>
          <button
            aria-label="Next order"
            className="circle"
            disabled={busy || idx === count - 1}
            onClick={() => navigate(1)}
          >
            <Icon name="next" />
          </button>
        </div>
      </Hero>
      <div className="split">
        <section className="glass source">
          <h2>Original message</h2>
          <div className="identity">
            <span className="circle">
              <Icon name={channelIcon(m.channel)} />
            </span>
            <span className="who">
              {name}
              <span className="caption">
                {title(m.channel)} · {clock(m.created)}
              </span>
            </span>
          </div>
          <blockquote>{m.body}</blockquote>
          <span className="caption ref">ID · {m.id}</span>
        </section>
        <section className="glass active">
          <div className="heading">
            <h2>Parsed order</h2>
            {open && (
              <div className="select kind">
                <select
                  aria-label="Order type"
                  value={intent}
                  disabled={busy}
                  onChange={(e) =>
                    set({ intent: e.target.value, confirmed: false })
                  }
                >
                  <option value="new">New order</option>
                  <option value="change">Change</option>
                  <option value="cancel">Cancellation</option>
                  <option value="other">Other</option>
                </select>
                <Icon name="down" />
              </div>
            )}
          </div>
          {m.error && (
            <p className="flag" role="alert">
              {m.error}
            </p>
          )}
          {!open && (
            <button
              className="subtle"
              disabled={busy}
              onClick={() => decide("retry")}
            >
              Retry {m.approval ? "approval" : "parsing"}
            </button>
          )}
          {open && (
            <fieldset disabled={busy}>
              {notes.map((reason) => (
                <Flag key={reason}>{reason}</Flag>
              ))}
              {needsTarget && (
                <div className="target">
                  <select
                    aria-label="Select original order"
                    value={order?.id || ""}
                    onChange={(e) =>
                      set({ target: e.target.value, confirmed: false })
                    }
                  >
                    <option value="">Choose original order</option>
                    {prior.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.id} · {day(o.updated)}
                      </option>
                    ))}
                  </select>
                  {order && <Basket lines={order.lines} catalog={catalog} />}
                </div>
              )}
              {intent === "other" && (
                <Flag>
                  No order detected. Reject or correct the order type.
                </Flag>
              )}
              {intent !== "other" && !cancel && (
                <>
                  <div className="line headers caption">
                    <span>Product</span>
                    <span>Qty</span>
                    <span>Unit</span>
                    <span>Amount</span>
                  </div>
                  {lines.map((l, i) => {
                    const p = catalog[l.sku || ""],
                      recommended =
                        l.candidates
                          ?.map((c) => catalog[c.sku])
                          .filter(Boolean) || [];
                    const key = "line-" + i;
                    return (
                      <div className="line" key={key}>
                        <div className="item">
                          <div className="select product">
                            <span>
                              {p?.name || title(l.name || "Select product")}
                            </span>
                            <Icon name="down" />
                            <select
                              aria-label={"Product " + (i + 1)}
                              aria-describedby={flags[i] ? key : undefined}
                              value={
                                l.confidence === "check" &&
                                flags[i].startsWith("Approximate")
                                  ? ""
                                  : l.sku || ""
                              }
                              onChange={(e) => {
                                const next = catalog[e.target.value];
                                if (next)
                                  update(i, {
                                    sku: next.sku,
                                    unit: next.unit,
                                    confidence: "confirmed",
                                  });
                              }}
                            >
                              <option value="" disabled>
                                Choose product and pack
                              </option>
                              {recommended.length > 0 && (
                                <optgroup label="Top matches">
                                  {recommended.map((x) => (
                                    <option key={x.sku} value={x.sku}>
                                      {prodLabel(x)}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label="Full catalog">
                                {data.products
                                  .filter((x) => !recommended.includes(x))
                                  .map((x) => (
                                    <option value={x.sku} key={x.sku}>
                                      {prodLabel(x)}
                                    </option>
                                  ))}
                              </optgroup>
                            </select>
                          </div>
                          <div className="caption">
                            {p
                              ? p.brand +
                                " · " +
                                p.pack.replace(" x ", " × ") +
                                " · " +
                                p.sku
                              : "Pack unconfirmed"}
                          </div>
                        </div>
                        <input
                          inputMode="numeric"
                          type="text"
                          autoComplete="off"
                          aria-label={"Quantity " + (i + 1)}
                          aria-describedby={flags[i] ? key : undefined}
                          maxLength={4}
                          value={l.qty ?? ""}
                          placeholder="–"
                          onChange={(e) => {
                            if (/^\d{0,4}$/.test(e.target.value))
                              update(i, {
                                qty: Number(e.target.value) || null,
                              });
                          }}
                        />
                        <div className="select unit">
                          <select
                            value={l.unit || ""}
                            aria-label={"Unit " + (i + 1)}
                            onChange={(e) =>
                              update(i, { unit: e.target.value })
                            }
                          >
                            <option value="" disabled>
                              Unit
                            </option>
                            <option value="case">Case</option>
                            <option value="bag">Bag</option>
                          </select>
                          <Icon name="down" />
                        </div>
                        <span className="price">
                          {l.qty && p ? money(cost(l, catalog)) : "—"}
                        </span>
                        <button
                          className="circle"
                          aria-label={"Remove line " + (i + 1)}
                          onClick={() =>
                            set({
                              lines: lines.filter((_, j) => i !== j),
                              confirmed: false,
                            })
                          }
                        >
                          <Icon name="remove" />
                        </button>
                        {flags[i] && (
                          <div id={key} className="reason">
                            <Flag>{flags[i]}</Flag>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {lines.length === 0 && (
                    <p className="caption">
                      No lines. Add a product before approving.
                    </p>
                  )}
                  <button
                    className="subtle"
                    onClick={() =>
                      set({ lines: [...lines, { ...blank }], confirmed: false })
                    }
                  >
                    <Icon name="plus" />
                    Add line
                  </button>
                </>
              )}
              {needsTarget && (
                <label className="confirm">
                  <input
                    type="checkbox"
                    disabled={!order}
                    checked={confirmed}
                    onChange={(e) => set({ confirmed: e.target.checked })}
                  />
                  {cancel
                    ? "Cancel this entire order"
                    : "Replace all original lines with these lines"}
                </label>
              )}
            </fieldset>
          )}
          {(open || m.state === "parse_error") && (
            <footer>
              <button
                disabled={busy}
                className="reject"
                onClick={() => decide("reject")}
              >
                Reject
              </button>
              {open && (
                <button
                  className="primary"
                  disabled={!valid}
                  onClick={approve}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (!shortcut || e.repeat))
                      e.preventDefault();
                  }}
                >
                  {busy ? "Saving…" : "Approve order"}
                  {shortcut && <Icon name="arrow" />}
                </button>
              )}
            </footer>
          )}
        </section>
      </div>
    </article>
  );
}
