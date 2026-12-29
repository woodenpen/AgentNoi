import { localTime } from "./calendar.ts";

const WINDOW = 30 * 86400000;
const CAP = 8;
type Move = {
  serial: number;
  plan: string;
  at: number;
  from: number;
  to: number;
  hour: number;
  day: string;
};
/** Local timing signals only. Never put these rows in a prompt or a notice. */
export type ReviewTiming = {
  version: number;
  disabled: boolean;
  hour?: number;
  moves: Move[];
};
export type TimingChange = { version: number } & (
  | { choice: "set" | "accept"; hour: number }
  | { choice: "dismiss" | "reset" | "disable" | "enable" }
);
const initial = (): ReviewTiming => ({ version: 0, disabled: false, moves: [] });
const recent = (state: ReviewTiming, now: number) =>
  state.moves.filter((m) => m.at <= now && m.at > now - WINDOW);

export function recordMove(
  saved: ReviewTiming | undefined,
  plan: string,
  now: number,
  from: number,
  to: number,
): ReviewTiming {
  const state = saved ?? initial();
  if (state.disabled || from === to || from <= now || to <= now) return state;
  const target = new Date(to);
  const action = {
    serial: state.version + 1,
    plan,
    at: now,
    from,
    to,
    hour: target.getHours(),
    day: localTime(target).slice(0, 10),
  };
  const moves = [action, ...recent(state, now).filter((m) => m.plan !== plan)].slice(0, CAP);
  return { ...state, version: state.version + 1, moves };
}

export function reviewTiming(saved: ReviewTiming | undefined, now: number) {
  const state = saved ?? initial();
  const moves = state.disabled ? [] : recent(state, now);
  // Each plan gets one vote. A batch rescheduled for a single day is weak evidence.
  const hours = new Set(moves.map((m) => m.hour));
  let candidate: { hour: number; support: number; days: number } | undefined;
  for (const hour of hours) {
    if (hour === state.hour) continue;
    const same = moves.filter((m) => m.hour === hour);
    const days = new Set(same.map((m) => m.day)).size;
    if (same.length >= 3 && days >= 2 && same.length * 5 >= moves.length * 4) {
      candidate = { hour, support: same.length, days };
      break;
    }
  }
  return {
    version: state.version,
    disabled: state.disabled,
    hour: state.hour,
    candidate,
    moves: moves.map(({ serial, from, to, hour }) => ({ serial, from, to, hour })),
  };
}

export function changeTiming(
  saved: ReviewTiming | undefined,
  change: TimingChange,
  now: number,
): ReviewTiming {
  const current = reviewTiming(saved, now);
  if (change.version !== current.version) throw Error("复盘偏好已有变化，请重新查看。");
  const state = saved ?? initial();
  // Deciding on a suggestion starts a new evidence window.
  const next: ReviewTiming = { ...state, version: state.version + 1, moves: [] };
  switch (change.choice) {
    case "accept":
    case "set":
      if (!Number.isInteger(change.hour) || change.hour < 0 || change.hour > 23)
        throw Error("请选择有效的本地时段。");
      if (change.choice === "accept" && current.candidate?.hour !== change.hour)
        throw Error("这条建议已失效，请重新查看。");
      next.hour = change.hour;
      return next;
    case "dismiss":
      if (!current.candidate) throw Error("建议已更新，请重新查看。");
      return next;
    case "disable":
    case "enable":
      next.disabled = change.choice === "disable";
      return next;
    case "reset":
      delete next.hour;
      return next;
    default:
      throw Error("未知偏好操作。");
  }
}
