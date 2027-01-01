import { Pool } from "pg";
import { z } from "zod";
import products from "../../../data/products.json";
import customers from "../../../data/customers.json";

export const runtime = "nodejs";
const globalDb = globalThis as typeof globalThis & { pool?: Pool };
const pool = (globalDb.pool ??= new Pool({
  connectionString:
    process.env.DATABASE_URL || "postgresql://dock:dock@127.0.0.1:55432/dock",
}));
const line = z
  .object({
    sku: z.string(),
    qty: z.number().int().positive().max(9999),
    unit: z.string(),
  })
  .strict()
  .refine((l) => products.some((p) => p.sku === l.sku && p.unit === l.unit));
const payload = z
  .object({
    id: z.string().regex(/^[\w-]{1,64}$/),
    customer: z.string().refine((x) => customers.some((c) => c.id === x)),
    intent: z.enum(["new", "change", "cancel"]),
    target: z.string().nullable(),
    version: z.number().int().positive().nullable(),
    lines: z.array(line).max(50),
  })
  .strict()
  .refine(
    (p) =>
      (p.intent === "cancel" ? !p.lines.length : p.lines.length > 0) &&
      (p.intent === "new"
        ? p.target === null && p.version === null
        : !!p.target && !!p.version),
  );
const error = (message: string, status: number) =>
  Response.json({ error: message }, { status });

export async function POST(req: Request) {
  if (process.env.NEXT_PUBLIC_DEMO === "1") {
    // For the public sandbox the caller owns a private tab snapshot. No shared database.
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object") return error("Invalid order", 422);
    const { prior, ...proposal } = input;
    const checked = payload.safeParse(proposal);
    if (!checked.success)
      return error("Check the product, quantity and unit", 422);
    const p = checked.data;
    if (new Set(p.lines.map((l) => l.sku)).size !== p.lines.length)
      return error("Combine duplicate products", 422);
    const now = new Date().toISOString();
    if (p.intent === "new")
      return Response.json({
        id: "PO-" + p.id,
        customer: p.customer,
        lines: p.lines,
        version: 1,
        cancelled: false,
        updated: now,
      });
    const existing = z
      .object({
        id: z.string(),
        customer: z.string(),
        version: z.number().int(),
        cancelled: z.boolean(),
        lines: z.array(line).max(50),
      })
      .safeParse(prior);
    if (
      !existing.success ||
      existing.data.cancelled ||
      existing.data.customer !== p.customer ||
      existing.data.version !== p.version ||
      existing.data.id !== p.target
    )
      return error("Select a current open order for this buyer", 409);
    return Response.json({
      ...existing.data,
      lines: p.intent === "cancel" ? existing.data.lines : p.lines,
      version: existing.data.version + 1,
      cancelled: p.intent === "cancel",
      updated: now,
    });
  }

  if (
    req.headers.get("authorization") !==
    "Bearer " + (process.env.ERP_TOKEN || "demo-local")
  )
    return error("Agent credential required", 401);
  const parsed = payload.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error("Invalid order or pack", 422);
  const p = parsed.data,
    db = await pool.connect();
  try {
    await db.query("BEGIN");
    // The immutable approval and row lock serialize retries, including lost HTTP replies.
    const approved = await db.query(
      "SELECT id FROM inbox WHERE id=$1 AND customer=$2 AND approval=$3::jsonb FOR UPDATE",
      [p.id, p.customer, p],
    );
    if (!approved.rowCount) {
      await db.query("ROLLBACK");
      return error("Approval missing", 409);
    }
    const old = await db.query("SELECT result FROM receipts WHERE id=$1", [
      p.id,
    ]);
    if (old.rowCount) {
      await db.query("COMMIT");
      return Response.json(old.rows[0].result);
    }
    if (process.env.ERP_FAIL === "1") throw Error("Simulated outage");
    const changed =
      p.intent === "new"
        ? await db.query(
            "INSERT INTO orders(id, customer, lines) VALUES($1,$2,$3) RETURNING *",
            ["PO-" + p.id, p.customer, JSON.stringify(p.lines)],
          )
        : await db.query(
            "UPDATE orders SET lines=coalesce($1::jsonb,lines), cancelled=$2, version=version+1, updated=now() WHERE id=$3 AND customer=$4 AND version=$5 AND NOT cancelled RETURNING *",
            [
              p.intent === "cancel" ? null : JSON.stringify(p.lines),
              p.intent === "cancel",
              p.target,
              p.customer,
              p.version,
            ],
          );
    if (!changed.rowCount) {
      await db.query("ROLLBACK");
      return error("Order changed or closed. Refresh and review.", 409);
    }
    const result = changed.rows[0];
    await db.query("INSERT INTO receipts(id,payload,result) VALUES($1,$2,$3)", [
      p.id,
      p,
      result,
    ]);
    await db.query("COMMIT");
    return Response.json(result);
  } catch {
    await db.query("ROLLBACK");
    return error("ERP unavailable", 503);
  } finally {
    db.release();
  }
}
