/** How much you have talked, worked out in your own browser from who is speaking. Nothing is sent anywhere. */

/** One second of the call. */
export type TalkSample = { me: boolean; speakers: number };

export type TalkTotals = {
  /** Seconds you spoke. */
  mine: number;
  /** Seconds of speech from everyone, you included; two people at once count twice. */
  all: number;
  /** The last few minutes, for the nudge. */
  recent: TalkSample[];
};

export const NUDGE_WINDOW_SECONDS = 5 * 60;
/** Not worth mentioning until there has been this much talk in the window. */
const NUDGE_MIN_SPEECH = 90;
const NUDGE_SHARE = 0.6;
/** With two people, half the talking each is normal, so the nudge needs a group. */
const NUDGE_MIN_PEOPLE = 3;

export const emptyTotals: TalkTotals = { mine: 0, all: 0, recent: [] };

export function addSample(totals: TalkTotals, sample: TalkSample): TalkTotals {
  return {
    mine: totals.mine + (sample.me ? 1 : 0),
    all: totals.all + sample.speakers,
    recent: [...totals.recent, sample].slice(-NUDGE_WINDOW_SECONDS),
  };
}

/** Your part of all the talking, as a whole percentage. */
export function share(totals: Pick<TalkTotals, "mine" | "all">): number {
  return totals.all > 0 ? Math.round((totals.mine / totals.all) * 100) : 0;
}

/** You have been doing most of the talking lately. */
export function shouldNudge(recent: readonly TalkSample[], people: number): boolean {
  const all = recent.reduce((sum, sample) => sum + sample.speakers, 0);
  const mine = recent.filter((sample) => sample.me).length;
  return people >= NUDGE_MIN_PEOPLE && all >= NUDGE_MIN_SPEECH && mine / all >= NUDGE_SHARE;
}
