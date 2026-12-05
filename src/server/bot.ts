// The bot: entry by House card, weekly missions, review by the team.
//
// Participants send their work to the bot in a private chat. The bot copies it
// to the team chat with buttons; a tap there awards Karma through the same
// `award()` as everything else. Files are never downloaded or stored — only
// Telegram's own file ids.
import "@tanstack/react-start/server-only";

import { FieldValue, Timestamp } from "firebase-admin/firestore";

import { award } from "./award";
import { getAppMeta } from "./config";
import { db } from "./firebase-admin";
import { isHouse } from "./houses";
import { getRole } from "./roles";
import { members, missions, seasons, seasonState, submissions } from "./store";
import { BOT_USERNAME, tg } from "./telegram-api";
import { runFirstLogin } from "./users";
import type { House } from "../lib/app-entry";
import {
  intentOf,
  parseMission,
  reviewData,
  type Intent,
  type TgMessage,
  type TgUpdate,
  type TgUser,
} from "../lib/bot-parse";
import { deadlineText, T } from "../lib/bot-text";

const staffChat = () => Number(process.env.STAFF_CHAT_ID) || null;
const channel = () => process.env.CHANNEL_ID || null;

const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) =>
  tg<{ message_id: number }>("sendMessage", { chat_id: chatId, text, ...extra });

const appButton = (appUrl: string) => ({
  reply_markup: { inline_keyboard: [[{ text: T.openApp, web_app: { url: appUrl } }]] },
});

interface Actor {
  memberId: string;
  name: string;
  house: House | null;
}

/** The game profile behind a Telegram account, if it is in the game. */
async function actorOf(telegramId: number): Promise<Actor | null> {
  const user = (await db.collection("users").doc(String(telegramId)).get()).data();
  if (!user || user.status !== "active" || !user.memberId) return null;
  const snap = await members().doc(user.memberId).get();
  const m = snap.data();
  if (!m || m.active === false) return null;
  return { memberId: snap.id, name: m.name ?? "", house: isHouse(m.house) ? m.house : null };
}

interface OpenMission {
  id: string;
  title: string;
  reward: number;
  closesAt: number;
}

/** The mission that takes work right now: open, not expired, soonest deadline. */
async function openMission(): Promise<OpenMission | null> {
  const meta = await getAppMeta();
  const snap = await missions().where("status", "==", "open").limit(10).get();
  const now = Date.now();
  const list = snap.docs
    .map((d) => {
      const x = d.data() as {
        title?: string;
        reward?: number;
        closesAt?: Timestamp;
        seasonId?: string;
      };
      return {
        id: d.id,
        title: x.title ?? "",
        reward: x.reward ?? meta.config.amounts.mission,
        closesAt: x.closesAt?.toMillis() ?? 0,
        seasonId: x.seasonId ?? null,
      };
    })
    .filter((x) => x.closesAt > now && (!x.seasonId || x.seasonId === meta.currentSeasonId))
    .sort((a, b) => a.closesAt - b.closesAt);
  return list[0] ?? null;
}

async function onStart(msg: TgMessage, user: TgUser, payload: string | null, appUrl: string) {
  if (msg.chat.type !== "private") return;
  const chat = msg.chat.id;

  if (payload?.startsWith("m_")) {
    if (!(await actorOf(user.id))) return say(chat, T.needCard);
    const mission = await openMission();
    if (!mission) return say(chat, T.noMission, appButton(appUrl));
    const meta = await getAppMeta();
    return say(
      chat,
      T.missionAsk(mission.title, deadlineText(mission.closesAt, meta.config.timezone)),
    );
  }

  // The update came through the secret-protected webhook, so `user` is as
  // trustworthy here as signed initData is in the Mini App.
  const entry = await runFirstLogin({ user, startParam: payload });
  if (entry.status === "active") {
    const text = payload?.startsWith("c_")
      ? T.welcome(user.first_name ?? "Привіт", entry.house)
      : T.alreadyIn;
    return say(chat, text, appButton(appUrl));
  }
  return say(chat, entry.codeProblem ? T.codeProblem(entry.codeProblem) : T.needCard);
}

async function onWork(msg: TgMessage, user: TgUser, work: Extract<Intent, { type: "work" }>) {
  const chat = msg.chat.id;
  const actor = await actorOf(user.id);
  if (!actor) return say(chat, T.needCard);
  const mission = await openMission();
  if (!mission) return say(chat, T.noMission);
  const team = staffChat();
  if (!team) {
    console.error("[bot] STAFF_CHAT_ID is not set — work cannot be reviewed");
    return say(chat, T.notReady);
  }

  const id = `${mission.id}_${actor.memberId}`;
  const ref = submissions().doc(id);
  const before = (await ref.get()).data()?.status as string | undefined;
  if (before === "approved" || before === "best") return say(chat, T.alreadyAccepted);

  const copy = await tg<{ message_id: number }>("copyMessage", {
    chat_id: team,
    from_chat_id: chat,
    message_id: msg.message_id,
  });
  if (!copy) return say(chat, T.notReady);
  const meta = await getAppMeta();
  await say(team, T.reviewCard(actor.name, actor.house, mission.title), {
    reply_to_message_id: copy.message_id,
    reply_markup: {
      inline_keyboard: [
        [{ text: T.btnOk(mission.reward), callback_data: reviewData("ok", id) }],
        [
          {
            text: T.btnBest(meta.config.amounts.missionBest),
            callback_data: reviewData("best", id),
          },
          { text: T.btnRetry, callback_data: reviewData("retry", id) },
        ],
      ],
    },
  });
  await ref.set({
    missionId: mission.id,
    memberId: actor.memberId,
    name: actor.name,
    house: actor.house,
    telegramId: user.id,
    chatId: chat,
    messageId: msg.message_id,
    kind: work.kind,
    fileId: work.fileId,
    text: work.text.slice(0, 500),
    status: "pending",
    at: FieldValue.serverTimestamp(),
  });
  return say(chat, before ? T.workReplaced : T.workReceived);
}

async function onReview(
  cb: NonNullable<TgUpdate["callback_query"]>,
  review: Extract<Intent, { type: "review" }>,
) {
  const answer = (text?: string) => tg("answerCallbackQuery", { callback_query_id: cb.id, text });
  if (!(await getRole(cb.from.id))) return answer(T.staffOnly);

  const ref = submissions().doc(review.submissionId);
  const sub = (await ref.get()).data();
  const card = cb.message;
  const dropButtons = () =>
    card
      ? tg("editMessageReplyMarkup", {
          chat_id: card.chat.id,
          message_id: card.message_id,
          reply_markup: { inline_keyboard: [] },
        })
      : null;
  if (!sub || sub.status !== "pending") {
    await dropButtons();
    return answer(T.alreadyReviewed);
  }

  const meta = await getAppMeta();
  const mission = (await missions().doc(sub.missionId).get()).data() as
    | { title?: string; reward?: number }
    | undefined;
  const title = mission?.title ?? "";
  const reviewer = cb.from.first_name ?? "команда";
  let amount = 0;

  if (review.verdict === "retry") {
    await ref.update({
      status: "retry",
      reviewedBy: cb.from.id,
      reviewedAt: FieldValue.serverTimestamp(),
    });
    await say(sub.chatId, T.retry(title));
  } else {
    amount =
      review.verdict === "best"
        ? meta.config.amounts.missionBest
        : (mission?.reward ?? meta.config.amounts.mission);
    // The key makes a second tap, or two counsellors at once, award only once.
    const res = await award({
      memberId: sub.memberId,
      amount,
      kind: "mission",
      reason: title || "Місія",
      ref: sub.missionId,
      by: cb.from.id,
      key: `mission:${sub.missionId}:${sub.memberId}`,
    });
    await ref.update({
      status: review.verdict === "best" ? "best" : "approved",
      amount,
      reviewedBy: cb.from.id,
      reviewedAt: FieldValue.serverTimestamp(),
    });
    await say(
      sub.chatId,
      review.verdict === "best" ? T.best(title, amount) : T.approved(title, amount),
    );
    if (res.statusUp) await say(sub.chatId, T.statusUp(res.statusUp));
  }
  await dropButtons();
  if (card) {
    await say(card.chat.id, T.reviewed(review.verdict, amount, reviewer), {
      reply_to_message_id: card.message_id,
    });
  }
  return answer();
}

async function onCommand(msg: TgMessage, user: TgUser, name: string, args: string) {
  const chat = msg.chat.id;
  if (name === "id") return say(chat, T.ids(chat, user.id));
  // Everything else is for the team; a participant's stray command is ignored.
  if (!(await getRole(user.id))) return null;
  const meta = await getAppMeta();

  if (name === "mission") {
    if (!args) return say(chat, T.missionHelp);
    if (!meta.currentSeasonId) return say(chat, T.missionNoSeason);
    const draft = parseMission(args, Date.now(), meta.config.timezone);
    if ("error" in draft) return say(chat, T.missionHelp);
    const reward = meta.config.amounts.mission;
    const ref = await missions().add({
      title: draft.title,
      description: draft.description,
      reward,
      closesAt: Timestamp.fromMillis(draft.closesAt),
      seasonId: meta.currentSeasonId,
      status: "open",
      createdBy: user.id,
      createdAt: FieldValue.serverTimestamp(),
    });
    const link = `https://t.me/${BOT_USERNAME}?start=m_${ref.id}`;
    const until = deadlineText(draft.closesAt, meta.config.timezone);
    const post = T.missionPost(draft.title, draft.description, until, reward);
    const target = channel();
    const posted = target
      ? await say(target as unknown as number, post, {
          reply_markup: { inline_keyboard: [[{ text: T.submitMission, url: link }]] },
        })
      : null;
    await say(chat, T.missionCreated(draft.title, until, link, !!posted));
    return posted ? null : say(chat, post);
  }
  if (name === "close") {
    const open = await missions().where("status", "==", "open").get();
    const batch = db.batch();
    open.docs.forEach((d) => batch.update(d.ref, { status: "closed" }));
    await batch.commit();
    return say(chat, T.missionsClosed(open.size));
  }
  if (name === "score") {
    const season = meta.currentSeasonId
      ? seasonState(await seasons().doc(meta.currentSeasonId).get())
      : null;
    if (!season) return say(chat, T.noSeason);
    return say(chat, T.score(season.title, season.score.circles.sum, season.score.spikes.sum));
  }
  if (name === "help") return say(chat, T.staffHelp);
  return null;
}

/** Handle one webhook update. `appUrl` is the Mini App address for buttons. */
export async function handleUpdate(update: TgUpdate, appUrl: string): Promise<void> {
  const intent = intentOf(update);
  if (intent.type === "ignore") return;
  if (intent.type === "review") {
    await onReview(update.callback_query!, intent);
    return;
  }
  const msg = update.message!;
  const user = msg.from!;
  if (intent.type === "start") await onStart(msg, user, intent.payload, appUrl);
  else if (intent.type === "work") await onWork(msg, user, intent);
  else await onCommand(msg, user, intent.name, intent.args);
}
