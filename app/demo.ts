import type { Desk, Message, Order, Draft } from "./page";

type Session = Desk & { aliases: Record<string, Record<string, string>> };
type Decision = Draft & { version: number | null };
const storageKey = "dockledger:desk:v1";

async function call(path: string, body?: unknown) {
  const r = await fetch(
    path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (!r.ok) {
    const problem = await r.json().catch(() => ({}));
    throw Error(
      problem.error ||
        (typeof problem.detail === "string" && problem.detail) ||
        "Demo service unavailable. Check the input and try again.",
    );
  }
  return r.json();
}

export function resetDemo() {
  sessionStorage.removeItem(storageKey);
}

export async function runDemo(path: string, body?: unknown) {
  const cached = sessionStorage.getItem(storageKey);
  const data: Session = cached ? JSON.parse(cached) : await call("/api/intake");
  function save() {
    sessionStorage.setItem(storageKey, JSON.stringify(data));
  }
  if (path === "/desk") {
    if (!cached) save();
    return data;
  }
  if (path === "/messages") {
    const sample = body as Message;
    const previous = data.inbox.find((m) => m.id === sample.id);
    if (previous) {
      if (
        previous.body !== sample.body ||
        previous.customer !== sample.customer ||
        previous.channel !== sample.channel
      )
        throw Error("That ID already belongs to another message.");
      return previous;
    }
    const m = await call("/api/intake", {
      ...sample,
      aliases: data.aliases[sample.customer] ?? {},
    });
    data.inbox.unshift(m);
    save();
    return m;
  }
  const [, , key, action] = path.split("/");
  const m = data.inbox.find((row) => row.id === key);
  if (!m) throw Error("Unknown message");
  if (["posted", "rejected"].includes(m.state)) return m;
  if (action === "reject" && m.state !== "erp_error") {
    m.state = "rejected";
    save();
    return m;
  }
  const a = (action === "retry" ? m.approval : body) as Decision;
  if (!a || !["approve", "retry"].includes(action))
    throw Error("Review this message first.");
  const prior = data.orders.find((o) => o.id === a.target);
  const payload = {
    id: key,
    customer: m.customer,
    intent: a.intent,
    target: a.target,
    version: a.version,
    lines: a.lines.map(({ sku, qty, unit }) => ({ sku, qty, unit })),
  };
  let order: Order;
  try {
    order = await call("/api/erp", { ...payload, prior: prior ?? null });
  } catch (e) {
    m.state = "erp_error";
    m.approval = a;
    m.error = e instanceof Error ? e.message : "Retry ERP";
    save();
    return m;
  }
  for (const l of a.lines) {
    const old = l.source === undefined ? null : m.draft?.lines[l.source];
    if (
      old?.name &&
      l.sku &&
      old.sku !== l.sku &&
      m.body.toLowerCase().includes(old.name.toLowerCase())
    ) {
      const aliases = (data.aliases[m.customer] ??= {});
      aliases[old.name] = l.sku;
    }
  }
  data.orders = [order, ...data.orders.filter((o) => o.id !== order.id)];
  data.receipts.unshift({
    id: key,
    result: order,
    payload: { intent: a.intent },
  });
  m.state = "posted";
  m.approval = a;
  m.error = null;
  save();
  return m;
}
