/** 12400 → "12 400" (non-breaking thin grouping, as on the mockups). */
export function num(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** Ukrainian plural: plural(3, "місія", "місії", "місій") → "місії". */
export function plural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

const WEEKDAYS = ["неділі", "понеділка", "вівторка", "середи", "четверга", "п'ятниці", "суботи"];

/** "до неділі, 20:00" in the viewer's local time. */
export function deadline(at: number): string {
  const d = new Date(at);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `до ${WEEKDAYS[d.getDay()]}, ${hh}:${mm}`;
}
