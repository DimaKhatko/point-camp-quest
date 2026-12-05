#!/usr/bin/env bun
// Owner console for Point Karma:  bun run karma <command> [...]
// Every command that writes shows a preview first and needs --apply to write.
import { parseArgs } from "./lib";

const HELP = `
Point Karma — команди власника

  Початок
    doctor                                   перевірити ключі, базу і бота
    webhook set https://<адреса застосунку>   підключити бота | webhook info | webhook off
    staff add <telegramId> --name Оля [--role staff|owner]
    staff remove <telegramId> | staff list

  Список зміни і картки
    import <roster.csv> [--program cro-2027-1]   учасники + особисті коди
    cards [--program id] [--all] [--out out/cards.html]
    member list [--house spikes]
    member house <id> <circles|spikes>           перевести (поки без балів у сезоні)
    member code <id> <КОД>                        задати код родини (брат/сестра)
    member reissue <id>                           нова картка: загубили або змінили Telegram
    member off <id>                               закрити вхід (відкликана згода)
    member forget <id>                            прибрати ім'я та сліди учасника

  Сезони
    season status
    season open <id> --type online|camp --title "Сезон 2027" --from 2027-01-10 --to 2027-06-01 [--carry-from <id>]
    season close <id>

  Бали
    program <programId> [--title "Хорватія 2026"]   Карма за участь у програмі
    referral <КОД> --friend <мітка>                  друг сплатив завдаток (мітка без прізвищ, напр. номер угоди)

  Контроль
    verify                                   звірити суми з журналом
    backup                                   зберегти копію бази в backups/

  CSV для import: колонки name, house, program, consent, family (name обов'язкова).
  У грі лише ім'я та ініціал: «Марк К.». Прізвищ, телефонів і дат народження не вносимо.
`;

const [command, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);

const commands: Record<string, () => Promise<{ default: (a: typeof args) => Promise<void> }>> = {
  doctor: () => import("./cmd-doctor"),
  webhook: () => import("./cmd-webhook"),
  staff: () => import("./cmd-staff"),
  import: () => import("./cmd-import"),
  cards: () => import("./cmd-cards"),
  member: () => import("./cmd-member"),
  season: () => import("./cmd-season"),
  program: () => import("./cmd-program"),
  referral: () => import("./cmd-referral"),
  verify: () => import("./cmd-verify"),
  backup: () => import("./cmd-backup"),
};

if (!command || command === "help" || args.flags.help || !commands[command]) {
  console.log(HELP);
  process.exit(command && !commands[command] && command !== "help" ? 1 : 0);
}

const mod = await commands[command]!();
await mod.default(args);
process.exit(0);
