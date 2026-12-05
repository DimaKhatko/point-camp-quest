// A friend who came with a family code paid the deposit: Karma for every child
// of that family and points for their House. The discount itself is handled in
// the contract, not here. Safe to run again for the same friend.
import type { House } from "../src/lib/app-entry";
import { die, dryRunNote, open, opt, ownerId, slug, type Args } from "./lib";

export default async function referral(args: Args): Promise<void> {
  const code = (args._[0] ?? "").toUpperCase();
  const friend = opt(args, "friend");
  if (!code || !friend)
    die(
      "referral <КОД> --friend <мітка>   (мітка — номер угоди або ім'я з ініціалом, без прізвищ)",
    );
  const { store, config, currentSeasonId, FieldValue } = await open();
  const snap = await store.members().where("familyCode", "==", code).get();
  if (snap.empty) die(`Коду ${code} немає серед учасників.`);

  const key = slug(friend);
  const done = await store.referrals().doc(`${code}_${key}`).get();
  if (done.exists && !config.referral.perFriend) die("Цей друг уже зарахований.");
  const kids = snap.docs.filter((d) => d.data().active !== false);
  const houses = [
    ...new Set(
      kids.map((d) => d.data().house).filter((h): h is House => h === "circles" || h === "spikes"),
    ),
  ];

  console.log(`Код ${code}: ${kids.map((d) => d.data().name).join(", ")}.`);
  console.log(
    `Кожному +${config.amounts.referralMember} Карми; ${houses.length ? `Дому ${houses.join(" і ")} +${config.amounts.referralHouse}` : "Дому — нічого (немає Дому)"}.`,
  );
  if (!currentSeasonId) console.log("Сезон не відкрито: бали Дому не буде зараховано, лише Карма.");
  if (!dryRunNote(args)) return;

  const { award } = await import("../src/server/award");
  for (const d of kids) {
    await award({
      memberId: d.id,
      amount: config.amounts.referralMember,
      kind: "referral",
      reason: "Друг їде в PointCamp",
      ref: code,
      by: ownerId(),
      key: `ref:${code}:${key}:${d.id}`,
    });
  }
  if (currentSeasonId) {
    for (const house of houses) {
      await award({
        house,
        amount: config.amounts.referralHouse,
        kind: "referral",
        reason: "Новий друг у Домі",
        ref: code,
        by: ownerId(),
        key: `refh:${code}:${key}:${house}`,
      });
    }
  }
  await store
    .referrals()
    .doc(`${code}_${key}`)
    .set(
      {
        code,
        friend,
        memberIds: kids.map((d) => d.id),
        houses,
        by: ownerId(),
        at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  console.log(
    `✓ Зараховано.${config.referral.sameHouse && houses.length === 1 ? ` Друга варто записати в Дім ${houses[0]} (колонка house у списку зміни).` : ""}`,
  );
}
