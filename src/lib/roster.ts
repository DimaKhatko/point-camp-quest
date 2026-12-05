// Reading the shift roster (a CSV exported from a spreadsheet) and making the
// codes that go on House cards. Pure functions: no database, randomness is
// passed in — so the import can be tested and previewed before it writes.
import type { House } from "./app-entry";

export interface RosterRow {
  /** First name and, if needed, an initial: "Марк К.". No surnames. */
  name: string;
  house: House | null;
  programs: string[];
  consent: boolean;
  /** Children with the same value share one family code. */
  family: string | null;
  /** 1-based line in the file, for messages. */
  line: number;
}

export interface RosterParse {
  rows: RosterRow[];
  errors: string[];
  warnings: string[];
}

/** Minimal CSV reader: quotes, "" escapes, `,` or `;` (Excel) separators, BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    out.push(row);
  }
  return out.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

const HEADERS: Record<string, keyof Omit<RosterRow, "line">> = {
  name: "name",
  "ім'я": "name",
  імя: "name",
  имя: "name",
  house: "house",
  дім: "house",
  дом: "house",
  program: "programs",
  programs: "programs",
  програма: "programs",
  программа: "programs",
  consent: "consent",
  згода: "consent",
  согласие: "consent",
  family: "family",
  родина: "family",
  "сім'я": "family",
  семья: "family",
};

const HOUSE_WORDS: Record<string, House> = {
  circles: "circles",
  circle: "circles",
  c: "circles",
  кола: "circles",
  круги: "circles",
  spikes: "spikes",
  spike: "spikes",
  s: "spikes",
  шипи: "spikes",
  шипы: "spikes",
};

const YES = new Set(["yes", "y", "true", "1", "+", "так", "да", "є", "есть"]);
const NO = new Set(["no", "n", "false", "0", "-", "ні", "нет"]);

/**
 * Turn CSV text into roster rows. Columns (any order, Ukrainian or English
 * headers): name, house, program, consent, family. Only `name` is required.
 */
export function parseRoster(text: string, defaultProgram?: string): RosterParse {
  const table = parseCsv(text);
  const errors: string[] = [];
  const warnings: string[] = [];
  if (table.length === 0) return { rows: [], errors: ["файл порожній"], warnings };

  const header = table[0]!.map((h) => HEADERS[h.toLowerCase()] ?? null);
  if (!header.includes("name")) {
    return { rows: [], errors: ["немає колонки name (ім'я)"], warnings };
  }
  const col = (r: string[], key: string) => {
    const i = header.indexOf(key as never);
    return i >= 0 ? (r[i] ?? "") : "";
  };

  const rows: RosterRow[] = [];
  const seen = new Set<string>();
  table.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const name = col(r, "name").replace(/\s+/g, " ");
    if (!name) {
      errors.push(`рядок ${line}: порожнє ім'я`);
      return;
    }
    const houseRaw = col(r, "house").toLowerCase();
    const house = houseRaw ? (HOUSE_WORDS[houseRaw] ?? null) : null;
    if (houseRaw && !house) errors.push(`рядок ${line}: невідомий Дім «${col(r, "house")}»`);

    const consentRaw = col(r, "consent").toLowerCase();
    let consent = false;
    if (YES.has(consentRaw)) consent = true;
    else if (consentRaw && !NO.has(consentRaw)) {
      errors.push(`рядок ${line}: згода має бути «так» або «ні», а не «${col(r, "consent")}»`);
    } else if (!consentRaw)
      warnings.push(`рядок ${line}: ${name} — згоду не вказано, вхід у гру закритий`);

    const words = name.split(" ");
    if (words.length > 2 || (words[1] && words[1].replace(/\./g, "").length > 2)) {
      warnings.push(`рядок ${line}: «${name}» схоже на прізвище — у грі лише ім'я та ініціал`);
    }
    const key = `${name.toLowerCase()}|${house ?? ""}`;
    if (seen.has(key))
      errors.push(`рядок ${line}: «${name}» двічі в одному Домі — додайте ініціал`);
    seen.add(key);

    const programs = (col(r, "programs") || defaultProgram || "")
      .split(/[|,]/)
      .map((p) => p.trim())
      .filter(Boolean);
    rows.push({ name, house, programs, consent, family: col(r, "family") || null, line });
  });
  return { rows, errors, warnings };
}

const TRANSLIT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "h",
  ґ: "g",
  д: "d",
  е: "e",
  є: "ye",
  ж: "zh",
  з: "z",
  и: "y",
  і: "i",
  ї: "yi",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ю: "yu",
  я: "ya",
  ы: "y",
  э: "e",
  ё: "yo",
  ъ: "",
  ь: "",
  "'": "",
  "’": "",
};

/** "Злата К." → "ZLATA" — Latin capitals of the first word, for a family code. */
export function translit(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  let out = "";
  for (const ch of first.toLowerCase()) out += TRANSLIT[ch] ?? (/[a-z0-9]/.test(ch) ? ch : "");
  return out.toUpperCase();
}

/** A family code people can say out loud: name + two digits, e.g. "MARK27". */
export function makeFamilyCode(name: string, taken: Set<string>, rand: () => number): string {
  const stem = (translit(name) || "POINT").slice(0, 6);
  for (let i = 0; i < 200; i++) {
    const code = `${stem}${String(10 + Math.floor(rand() * 90))}`;
    if (!taken.has(code)) return code;
  }
  return `${stem}${Math.floor(rand() * 9000 + 1000)}`;
}

// No 0/O, 1/I/L — a counsellor may have to read the code off a card.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Personal one-time code for a House card. */
export function makeInviteCode(rand: () => number, length = 8): string {
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return out;
}

/**
 * Put members without a House into the smaller one, so the Houses end up
 * level. `counts` is the head count before the import.
 */
export function balanceHouses<T extends { house: House | null }>(
  rows: T[],
  counts: Record<House, number>,
): (T & { house: House })[] {
  const c = { ...counts };
  for (const r of rows) if (r.house) c[r.house]++;
  return rows.map((r) => {
    if (r.house) return r as T & { house: House };
    const house: House = c.circles <= c.spikes ? "circles" : "spikes";
    c[house]++;
    return { ...r, house };
  });
}
