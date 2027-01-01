CREATE TABLE IF NOT EXISTS inbox (
 id text PRIMARY KEY, customer text NOT NULL, channel text NOT NULL, body text NOT NULL,
 state text NOT NULL DEFAULT 'received', draft jsonb, approval jsonb, error text,
 created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS aliases (
 customer text, phrase text, sku text NOT NULL, PRIMARY KEY (customer,phrase)
);
CREATE TABLE IF NOT EXISTS orders (
 id text PRIMARY KEY, customer text NOT NULL, lines jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1, cancelled boolean NOT NULL DEFAULT false,
 updated timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS receipts (
 id text PRIMARY KEY, payload jsonb NOT NULL, result jsonb NOT NULL, posted timestamptz DEFAULT now()
);
