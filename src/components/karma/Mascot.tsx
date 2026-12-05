import type { House } from "../../lib/app-entry";

export type Mood = "happy" | "calm" | "determined";

/**
 * House mascots, built from the logo's own geometry: Circles is a circle,
 * Spikes is a triangle. The mood follows the House's standing, and the mascot
 * picks up an accessory with each status level — progress you can see without
 * a shop: 2 — headband, 3 — glasses, 4 — crown.
 *
 * Placeholder art: simple enough to be replaced by an illustrator's version
 * with the same props.
 */
export function Mascot({
  house,
  mood = "happy",
  level = 0,
  size = 120,
  className,
}: {
  house: House;
  mood?: Mood;
  level?: number;
  size?: number;
  className?: string;
}) {
  const spike = house === "spikes";
  // Face anchor: eyes sit lower on the triangle, where it is wide enough.
  const eyeY = spike ? 70 : 56;
  const [lx, rx] = spike ? [48, 72] : [46, 74];
  const mouthY = spike ? 89 : 80;
  const label = spike ? "Талісман Дому Spikes" : "Талісман Дому Circles";

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={className}
    >
      {spike ? (
        <path
          d="M60 18 L102 98 L18 98 Z"
          fill="var(--color-ink)"
          stroke="var(--color-ink)"
          strokeWidth="14"
          strokeLinejoin="round"
        />
      ) : (
        <circle cx="60" cy="62" r="48" fill="var(--color-ink)" />
      )}

      {level >= 3 ? (
        <g>
          <rect
            x={lx - 11}
            y={eyeY - 8}
            width="22"
            height="15"
            rx="6"
            fill="var(--color-action)"
            stroke="#fff"
            strokeWidth="2.5"
          />
          <rect
            x={rx - 11}
            y={eyeY - 8}
            width="22"
            height="15"
            rx="6"
            fill="var(--color-action)"
            stroke="#fff"
            strokeWidth="2.5"
          />
          <path
            d={`M${lx + 11} ${eyeY - 1} L${rx - 11} ${eyeY - 1}`}
            stroke="#fff"
            strokeWidth="2.5"
          />
        </g>
      ) : (
        <g>
          <ellipse cx={lx} cy={eyeY} rx="8" ry="10" fill="#fff" />
          <ellipse cx={rx} cy={eyeY} rx="8" ry="10" fill="#fff" />
          <circle cx={lx + 2} cy={eyeY + 2.5} r="4" fill="var(--color-ink)" />
          <circle cx={rx + 2} cy={eyeY + 2.5} r="4" fill="var(--color-ink)" />
          {mood === "determined" && (
            <path
              d={`M${lx - 11} ${eyeY - 15} L${lx + 6} ${eyeY - 10} M${rx + 11} ${eyeY - 15} L${rx - 6} ${eyeY - 10}`}
              stroke="#fff"
              strokeWidth="3"
              strokeLinecap="round"
            />
          )}
        </g>
      )}

      <path
        d={
          mood === "happy"
            ? `M50 ${mouthY} Q60 ${mouthY + 9} 70 ${mouthY}`
            : mood === "calm"
              ? `M53 ${mouthY + 1} Q60 ${mouthY + 5} 67 ${mouthY + 1}`
              : `M51 ${mouthY + 2} L69 ${mouthY + 2}`
        }
        stroke="#fff"
        strokeWidth="3.5"
        fill="none"
        strokeLinecap="round"
      />

      {level === 2 &&
        (spike ? (
          <path
            d="M43 48 L77 48"
            stroke="var(--color-action)"
            strokeWidth="7"
            strokeLinecap="round"
          />
        ) : (
          <path
            d="M19 38 Q60 20 101 38"
            stroke="var(--color-action)"
            strokeWidth="7"
            strokeLinecap="round"
            fill="none"
          />
        ))}

      {level >= 4 && (
        <path
          d={spike ? "M45 22 L48 4 L60 15 L72 4 L75 22 Z" : "M42 20 L45 2 L60 13 L75 2 L78 20 Z"}
          fill="#fff"
          stroke="var(--color-ink)"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

/** Small House mark for chips and lists: a dot or a triangle. */
export function HouseMark({
  house,
  size = 12,
  color = "var(--color-ink)",
}: {
  house: House;
  size?: number;
  color?: string;
}) {
  return house === "spikes" ? (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 100 100">
      <path d="M50 8 L94 90 L6 90 Z" fill={color} />
    </svg>
  ) : (
    <span
      aria-hidden="true"
      className="inline-block rounded-full"
      style={{ width: size, height: size, background: color }}
    />
  );
}

export const HOUSE_NAME: Record<House, string> = { circles: "Circles", spikes: "Spikes" };
export const HOUSE_BG: Record<House, string> = { circles: "bg-circles", spikes: "bg-spikes" };

/** Hand-drawn underline for handwritten notes. */
export function Scribble({ width = 180 }: { width?: number }) {
  return (
    <svg aria-hidden="true" width={width} height="12" viewBox={`0 0 ${width} 12`}>
      <path
        d={`M3 8 C ${width * 0.2} 2, ${width * 0.5} 11, ${width - 3} 4`}
        stroke="var(--color-ink)"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}
