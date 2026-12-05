// Printable House cards: one folded card per member, four to an A4 page.
// Left half is for the participant (QR opens the game and binds the account),
// right half is for the parents (family code for inviting friends).
// All wording here is a draft for the owner's approval.
import QRCode from "qrcode";

import type { House } from "../src/lib/app-entry";

export interface Card {
  name: string;
  house: House;
  inviteUrl: string;
  inviteCode: string;
  familyCode: string | null;
  referralUrl: string | null;
}

const HOUSE = {
  circles: { name: "Circles", bg: "#63CFD6" },
  spikes: { name: "Spikes", bg: "#FFC53D" },
} as const;

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function mascot(house: House): string {
  const body =
    house === "spikes"
      ? '<path d="M60 18 L102 98 L18 98 Z" fill="#10243A" stroke="#10243A" stroke-width="14" stroke-linejoin="round"/>'
      : '<circle cx="60" cy="62" r="48" fill="#10243A"/>';
  const [lx, rx, ey, my] = house === "spikes" ? [48, 72, 70, 89] : [46, 74, 56, 80];
  return `<svg viewBox="0 0 120 120" width="100%" height="100%">${body}
    <ellipse cx="${lx}" cy="${ey}" rx="8" ry="10" fill="#fff"/><ellipse cx="${rx}" cy="${ey}" rx="8" ry="10" fill="#fff"/>
    <circle cx="${lx + 2}" cy="${ey + 2.5}" r="4" fill="#10243A"/><circle cx="${rx + 2}" cy="${ey + 2.5}" r="4" fill="#10243A"/>
    <path d="M50 ${my} Q60 ${my + 9} 70 ${my}" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/></svg>`;
}

const qr = (url: string) =>
  QRCode.toString(url, {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: "#10243A", light: "#0000" },
  });

export async function cardsHtml(cards: Card[], discountText: string): Promise<string> {
  const blocks = await Promise.all(
    cards.map(async (c) => {
      const h = HOUSE[c.house];
      const parents = c.familyCode
        ? `<div class="side parents">
            <div>
              <p class="label">Для батьків</p>
              <p class="code">${esc(c.familyCode)}</p>
              <p class="text">Це код вашої родини в PointCamp. Якщо друзі поїдуть із ним у табір — знижка ${esc(discountText)} і їм, і вам.</p>
            </div>
            ${c.referralUrl ? `<div class="qr small">${await qr(c.referralUrl)}</div>` : ""}
          </div>`
        : `<div class="side parents"></div>`;
      return `<section class="card">
        <div class="side kid" style="background:${h.bg}">
          <div class="who">
            <div class="mascot">${mascot(c.house)}</div>
            <p class="label">Дім ${h.name}</p>
            <p class="name">${esc(c.name)}</p>
          </div>
          <div class="enter">
            <div class="qr">${await qr(c.inviteUrl)}</div>
            <p class="hint">Наведи камеру —<br>і ти в грі</p>
            <p class="tiny">${esc(c.inviteCode)}</p>
          </div>
        </div>
        ${parents}
      </section>`;
    }),
  );
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>Картки Домів — Point Karma</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@400;600;800&family=Unbounded:wght@700;900&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 12mm 10mm; }
  * { box-sizing: border-box; margin: 0; }
  body { font-family: Onest, system-ui, sans-serif; color: #10243A; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .card { display: grid; grid-template-columns: 1fr 1fr; width: 190mm; height: 64mm; margin-bottom: 4mm; border: 0.3mm dashed #9fb0bd; border-radius: 5mm; overflow: hidden; break-inside: avoid; }
  .side { padding: 6mm; display: flex; justify-content: space-between; gap: 4mm; }
  .parents { background: #fff; border-left: 0.3mm dashed #9fb0bd; align-items: flex-end; }
  .who { display: flex; flex-direction: column; justify-content: flex-end; }
  .mascot { width: 24mm; height: 24mm; margin-bottom: auto; }
  .label { font-size: 8pt; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; }
  .name { font-family: Unbounded, sans-serif; font-weight: 900; font-size: 17pt; line-height: 1.05; margin-top: 1mm; }
  .enter { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  .qr { width: 30mm; height: 30mm; background: #fff; padding: 2mm; border-radius: 3mm; }
  .qr.small { width: 24mm; height: 24mm; padding: 0; flex: none; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .hint { font-weight: 800; font-size: 9pt; margin-top: 2mm; line-height: 1.2; }
  .tiny { font-size: 6.5pt; letter-spacing: 0.12em; margin-top: 1mm; opacity: 0.7; }
  .code { font-family: Unbounded, sans-serif; font-weight: 900; font-size: 20pt; letter-spacing: 0.04em; margin: 1mm 0 2mm; }
  .text { font-size: 9pt; line-height: 1.35; max-width: 56mm; }
  @media screen { body { background: #EFF6F7; padding: 10mm; } .card { background: #fff; } }
</style></head><body>
${blocks.join("\n")}
</body></html>`;
}
