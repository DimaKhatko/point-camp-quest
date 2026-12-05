import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { HOUSE_NAME, HouseMark } from "../components/karma/Mascot";
import type { AwardReceipt, RosterMember } from "../lib/api-types";
import type { AdminAction, House, PendingUser } from "../lib/app-entry";
import { useRoster } from "../lib/queries";
import { haptic } from "../lib/telegram";
import { useTelegramAuth } from "../lib/telegram-auth";
import { staffAward, staffQueue, staffResolve, staffUndo } from "../server/api";

export const Route = createFileRoute("/team")({
  component: TeamPage,
});

type Target = { kind: "house"; house: House } | { kind: "member"; member: RosterMember };
type Receipt = AwardReceipt & { undone?: boolean };

const REASONS = ["Перемога у грі", "Допоміг іншим", "Ідея для табору", "Чисте бунгало"];

function newKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function TeamPage() {
  const { role, demo } = useTelegramAuth();
  const [tab, setTab] = useState<"award" | "queue">("award");

  if (!role && !demo) {
    return <p className="px-6 pt-10 text-[15px] font-semibold">Цей екран — для команди табору.</p>;
  }
  return (
    <div className="flex flex-col gap-4 px-[18px] pt-[18px]">
      <header className="flex items-end justify-between gap-3">
        <h1 className="text-[25px] font-extrabold tracking-tight">Команда</h1>
        <div className="flex rounded-2xl bg-surface p-1 text-sm font-bold">
          {(["award", "queue"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`min-h-10 rounded-xl px-4 ${tab === t ? "bg-ink text-white" : ""}`}
            >
              {t === "award" ? "Бали" : "Вхід"}
            </button>
          ))}
        </div>
      </header>
      {tab === "award" ? <AwardPanel /> : <QueuePanel />}
    </div>
  );
}

function AwardPanel() {
  const { session, demo } = useTelegramAuth();
  const roster = useRoster();
  const queryClient = useQueryClient();

  const [target, setTarget] = useState<Target>({ kind: "house", house: "spikes" });
  const [amount, setAmount] = useState(50);
  const [reason, setReason] = useState(REASONS[0]!);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  // One key per intended award: a retry after a network hiccup reuses it, so
  // the server records the award once.
  const [key, setKey] = useState(newKey);

  const amounts = roster.data?.amounts ?? [10, 25, 50, 100];
  const people = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = roster.data?.members ?? [];
    return q ? all.filter((m) => m.name.toLowerCase().includes(q)) : all;
  }, [roster.data, search]);

  const label = target.kind === "house" ? HOUSE_NAME[target.house] : target.member.name;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const receipt: AwardReceipt = demo
        ? { entryId: key, duplicate: false, label, amount, toHouse: amount, statusUp: null }
        : await staffAward({
            data: {
              token: session!,
              ...(target.kind === "house"
                ? { house: target.house }
                : { memberId: target.member.id }),
              amount,
              reason,
              key,
            },
          });
      haptic("success");
      if (!receipt.duplicate) setReceipts((r) => [receipt, ...r].slice(0, 8));
      setKey(newKey());
      void queryClient.invalidateQueries({ queryKey: ["houses"] });
    } catch {
      haptic("error");
      setError("Не записано. Перевір зв'язок і натисни ще раз — подвійного нарахування не буде.");
    } finally {
      setBusy(false);
    }
  };

  const undo = async (receipt: Receipt) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!demo) await staffUndo({ data: { token: session!, entryId: receipt.entryId } });
      setReceipts((rs) =>
        rs.map((r) => (r.entryId === receipt.entryId ? { ...r, undone: true } : r)),
      );
      void queryClient.invalidateQueries({ queryKey: ["houses"] });
    } catch {
      setError("Не вдалося скасувати.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="flex flex-col gap-2">
        <h2 className="text-[13px] font-bold text-muted-foreground">Дому</h2>
        <div className="grid grid-cols-2 gap-3 pb-1.5">
          {(["circles", "spikes"] as const).map((house) => {
            const on = target.kind === "house" && target.house === house;
            return (
              <button
                key={house}
                type="button"
                aria-pressed={on}
                onClick={() => setTarget({ kind: "house", house })}
                style={{ ["--tactile-edge" as string]: `var(--${house}-edge)` }}
                className={`tactile flex min-h-[84px] items-center justify-center gap-2.5 rounded-3xl text-lg font-extrabold outline-offset-[3px] ${
                  house === "circles" ? "bg-circles" : "bg-spikes"
                } ${on ? "outline outline-4 outline-ink" : ""}`}
              >
                <HouseMark house={house} size={20} />
                {HOUSE_NAME[house]}
              </button>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <label htmlFor="who" className="text-[13px] font-bold text-muted-foreground">
          Або особисто
        </label>
        <input
          id="who"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Пошук за іменем"
          className="min-h-12 rounded-2xl border border-border bg-surface px-3.5 text-[15px]"
        />
        <div className="flex max-h-[168px] flex-wrap gap-2 overflow-y-auto">
          {roster.isPending && (
            <p className="text-sm text-muted-foreground">Завантажуємо список…</p>
          )}
          {people.map((m) => {
            const on = target.kind === "member" && target.member.id === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={on}
                onClick={() => setTarget({ kind: "member", member: m })}
                className={`flex min-h-11 items-center gap-2 rounded-2xl px-3.5 text-sm font-bold ${
                  on ? "bg-ink text-white" : "bg-surface"
                }`}
              >
                {m.house && (
                  <HouseMark house={m.house} size={10} color={on ? "#fff" : "var(--color-ink)"} />
                )}
                {m.name}
              </button>
            );
          })}
          {roster.data && people.length === 0 && (
            <p className="text-sm text-muted-foreground">Нікого не знайдено.</p>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-[13px] font-bold text-muted-foreground">Скільки</h2>
        <div className="grid grid-cols-4 gap-2 pb-1.5">
          {amounts.map((n) => {
            const on = amount === n;
            return (
              <button
                key={n}
                type="button"
                aria-pressed={on}
                onClick={() => setAmount(n)}
                style={{ ["--tactile-edge" as string]: on ? "var(--action-edge)" : "#c9d6da" }}
                className={`tactile min-h-[54px] rounded-[18px] text-[17px] font-extrabold ${
                  on ? "bg-action text-white" : "bg-surface"
                }`}
              >
                +{n}
              </button>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <label htmlFor="reason" className="text-[13px] font-bold text-muted-foreground">
          За що
        </label>
        <input
          id="reason"
          type="text"
          value={reason}
          maxLength={120}
          onChange={(e) => setReason(e.target.value)}
          className="min-h-12 rounded-2xl border border-border bg-surface px-3.5 text-[15px]"
        />
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className="min-h-9 rounded-xl bg-muted px-3 text-[13px] font-semibold"
            >
              {r}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <p className="rounded-2xl bg-surface px-4 py-3 text-sm font-semibold text-destructive">
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={busy}
        onClick={submit}
        className="tactile mb-1.5 min-h-[60px] rounded-[22px] bg-action text-lg font-extrabold text-white"
      >
        {busy ? "Записуємо…" : `Нарахувати ${label} +${amount}`}
      </button>

      {receipts.length > 0 && (
        <section className="flex flex-col gap-2 rounded-3xl bg-surface p-4">
          <h2 className="font-hand -rotate-1 text-2xl">записано!</h2>
          {receipts.map((r) => (
            <div key={r.entryId} className="flex items-center justify-between gap-3 text-sm">
              <span className={r.undone ? "text-muted-foreground line-through" : "font-semibold"}>
                {r.label} +{r.amount}
                {r.statusUp ? ` · новий статус: ${r.statusUp}` : ""}
              </span>
              {r.undone ? (
                <span className="text-xs text-muted-foreground">скасовано</span>
              ) : (
                <button
                  type="button"
                  onClick={() => undo(r)}
                  className="min-h-9 rounded-xl bg-muted px-3 text-[13px] font-bold"
                >
                  Скасувати
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
}

/** People who opened the app without a House card. */
function QueuePanel() {
  const { session, demo } = useTelegramAuth();
  const roster = useRoster();
  const [bindFor, setBindFor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const queue = useQuery({
    queryKey: ["queue", session],
    enabled: demo || !!session,
    queryFn: (): Promise<PendingUser[]> =>
      demo
        ? Promise.resolve([
            {
              telegramId: 1,
              username: "davyd",
              firstName: "Давид",
              lastName: null,
              photoUrl: null,
              createdAt: Date.now(),
            },
          ])
        : staffQueue({ data: { token: session! } }),
  });

  const act = async (
    telegramId: number,
    action: AdminAction,
    extra: { house?: House; memberId?: string } = {},
  ) => {
    if (busy || demo) return;
    setBusy(true);
    try {
      await staffResolve({ data: { token: session!, telegramId, action, ...extra } });
      setBindFor(null);
      await queue.refetch();
    } finally {
      setBusy(false);
    }
  };

  if (queue.isPending) return <p className="text-sm text-muted-foreground">Завантажуємо…</p>;
  const rows = queue.data ?? [];
  if (rows.length === 0) {
    return (
      <p className="rounded-3xl bg-surface p-5 text-[15px] font-semibold">
        У черзі нікого. Усі зайшли за картками.
      </p>
    );
  }

  const small = "min-h-11 rounded-2xl px-3 text-sm font-bold";
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((u) => (
        <li key={u.telegramId} className="flex flex-col gap-3 rounded-3xl bg-surface p-4">
          <div>
            <p className="text-[17px] font-extrabold">
              {[u.firstName, u.lastName].filter(Boolean).join(" ") || "Без імені"}
            </p>
            <p className="text-sm text-muted-foreground">
              {u.username ? `@${u.username} · ` : ""}id {u.telegramId}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setBindFor(bindFor === u.telegramId ? null : u.telegramId)}
            className={`${small} bg-ink text-white`}
          >
            Це учасник зі списку
          </button>
          {bindFor === u.telegramId && (
            <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto">
              {(roster.data?.members ?? []).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={busy}
                  onClick={() => act(u.telegramId, "bind_member", { memberId: m.id })}
                  className="flex min-h-10 items-center gap-2 rounded-xl bg-muted px-3 text-[13px] font-bold"
                >
                  {m.house && <HouseMark house={m.house} size={10} />}
                  {m.name}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => act(u.telegramId, "confirm_house", { house: "circles" })}
              className={`${small} bg-circles`}
            >
              Новий у Circles
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => act(u.telegramId, "confirm_house", { house: "spikes" })}
              className={`${small} bg-spikes`}
            >
              Новий у Spikes
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => act(u.telegramId, "admit_newcomer")}
              className={`${small} bg-muted`}
            >
              Дім за балансом
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => act(u.telegramId, "reject")}
              className={`${small} bg-muted text-destructive`}
            >
              Не пускати
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
