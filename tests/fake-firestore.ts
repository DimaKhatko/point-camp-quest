// A small in-memory stand-in for Firestore, covering what the app uses:
// documents, equality queries, transactions, batches and field transforms.
// It lets the whole flow run in tests without a database or network.
import { Timestamp } from "firebase-admin/firestore";

type Data = Record<string, unknown>;

const isPlain = (v: unknown): v is Data =>
  typeof v === "object" && v !== null && Object.getPrototypeOf(v) === Object.prototype;

function transform(current: unknown, value: unknown): { drop: true } | { value: unknown } {
  const kind = (value as { constructor?: { name?: string } })?.constructor?.name ?? "";
  if (kind === "ServerTimestampTransform") return { value: Timestamp.now() };
  if (kind === "DeleteTransform") return { drop: true };
  if (kind === "ArrayUnionTransform") {
    const add = (value as { elements: unknown[] }).elements;
    const base = Array.isArray(current) ? current : [];
    return { value: [...base, ...add.filter((x) => !base.includes(x))] };
  }
  if (kind === "NumericIncrementTransform") {
    return {
      value: (typeof current === "number" ? current : 0) + (value as { operand: number }).operand,
    };
  }
  return { value };
}

function assign(target: Data, key: string, value: unknown, deep: boolean): void {
  if (deep && isPlain(value)) {
    const child = isPlain(target[key]) ? (target[key] as Data) : {};
    target[key] = child;
    for (const [k, v] of Object.entries(value)) assign(child, k, v, true);
    return;
  }
  const res = transform(target[key], value);
  if ("drop" in res) delete target[key];
  else target[key] = isPlain(res.value) ? structuredCloneKeep(res.value) : res.value;
}

// Timestamps must stay Timestamps, so copy plain objects only.
function structuredCloneKeep<T>(v: T): T {
  if (Array.isArray(v)) return v.map(structuredCloneKeep) as T;
  if (isPlain(v))
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, structuredCloneKeep(x)])) as T;
  return v;
}

export class FakeFirestore {
  data = new Map<string, Map<string, Data>>();
  private seq = 0;

  private col(name: string): Map<string, Data> {
    let c = this.data.get(name);
    if (!c) this.data.set(name, (c = new Map()));
    return c;
  }

  collection(name: string) {
    return new FakeQuery(this, name, []);
  }

  newId(): string {
    return `id${String(++this.seq).padStart(6, "0")}`;
  }

  read(col: string, id: string): Data | undefined {
    return this.col(col).get(id);
  }

  write(col: string, id: string, value: Data, mode: "set" | "merge" | "update"): void {
    const c = this.col(col);
    if (mode === "update" && !c.has(id)) throw new Error(`NOT_FOUND: ${col}/${id}`);
    const doc: Data = mode === "set" ? {} : (c.get(id) ?? {});
    for (const [key, v] of Object.entries(value)) {
      if (mode === "update" && key.includes(".")) {
        const path = key.split(".");
        let node = doc;
        for (const p of path.slice(0, -1))
          node = (node[p] = isPlain(node[p]) ? (node[p] as Data) : {}) as Data;
        assign(node, path[path.length - 1]!, v, false);
      } else assign(doc, key, v, mode === "merge");
    }
    c.set(id, doc);
  }

  remove(col: string, id: string): void {
    this.col(col).delete(id);
  }

  list(col: string): [string, Data][] {
    return [...this.col(col).entries()];
  }

  batch() {
    const ops: (() => void)[] = [];
    const b = {
      set: (ref: FakeDoc, v: Data, o?: { merge?: boolean }) => (
        ops.push(() => void ref.set(v, o)),
        b
      ),
      update: (ref: FakeDoc, v: Data) => (ops.push(() => void ref.update(v)), b),
      delete: (ref: FakeDoc) => (ops.push(() => void ref.delete()), b),
      commit: async () => ops.forEach((op) => op()),
    };
    return b;
  }

  async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    const tx = {
      get: (target: FakeDoc | FakeQuery) => target.get(),
      set: (ref: FakeDoc, v: Data, o?: { merge?: boolean }) => void ref.set(v, o),
      update: (ref: FakeDoc, v: Data) => void ref.update(v),
      delete: (ref: FakeDoc) => void ref.delete(),
    };
    return fn(tx);
  }
}

class FakeSnap {
  constructor(
    public ref: FakeDoc,
    private value: Data | undefined,
  ) {}
  get id() {
    return this.ref.id;
  }
  get exists() {
    return this.value !== undefined;
  }
  data() {
    return this.value === undefined ? undefined : structuredCloneKeep(this.value);
  }
}

class FakeDoc {
  constructor(
    private db: FakeFirestore,
    private col: string,
    public id: string,
  ) {}
  async get() {
    return new FakeSnap(this, this.db.read(this.col, this.id));
  }
  async set(v: Data, o?: { merge?: boolean }) {
    this.db.write(this.col, this.id, v, o?.merge ? "merge" : "set");
  }
  async update(v: Data) {
    this.db.write(this.col, this.id, v, "update");
  }
  async delete() {
    this.db.remove(this.col, this.id);
  }
}

type Filter = [field: string, op: string, value: unknown];

class FakeQuery {
  constructor(
    private db: FakeFirestore,
    private name: string,
    private filters: Filter[],
    private max = Infinity,
  ) {}
  doc(id?: string) {
    return new FakeDoc(this.db, this.name, id ?? this.db.newId());
  }
  async add(v: Data) {
    const ref = this.doc();
    await ref.set(v);
    return ref;
  }
  where(field: string, op: string, value: unknown) {
    return new FakeQuery(this.db, this.name, [...this.filters, [field, op, value]], this.max);
  }
  limit(n: number) {
    return new FakeQuery(this.db, this.name, this.filters, n);
  }
  count() {
    return { get: async () => ({ data: async () => ({ count: (await this.get()).size }) }) };
  }
  async get() {
    const docs = this.db
      .list(this.name)
      .filter(([, d]) =>
        this.filters.every(([f, op, v]) =>
          op === "=="
            ? d[f] === v
            : op === "!="
              ? d[f] !== undefined && d[f] !== v
              : Array.isArray(d[f]) && (d[f] as unknown[]).includes(v),
        ),
      )
      .slice(0, this.max)
      .map(([id, d]) => new FakeSnap(this.doc(id), d));
    return { docs, size: docs.length, empty: docs.length === 0 };
  }
}
