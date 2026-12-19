import { describe, expect, it } from "vitest";
import { diagnose, lossBetween, type FixId, type Sample, type Situation } from "./diagnose";

const healthy: Sample = {
  reconnecting: false,
  quality: "excellent",
  uploadLoss: 0,
  downloadLoss: 0,
  freezes: 0,
  roundTripMs: 40,
  limitedBy: null,
};
const on: Situation = { cameraOn: true, blurOn: false, applied: new Set() };
const found = (change: Partial<Sample>, situation: Situation = on) => diagnose({ ...healthy, ...change }, situation);

describe("connection doctor", () => {
  it("says nothing is wrong when nothing is", () => {
    expect(found({})).toEqual([]);
    expect(found({ uploadLoss: null, downloadLoss: null, roundTripMs: null, quality: "unknown" })).toEqual([]);
  });

  it("names the direction that is losing packets", () => {
    expect(found({ uploadLoss: 0.12 }).map((p) => p.title)).toEqual(["Your upload is struggling"]);
    expect(found({ downloadLoss: 0.2 }).map((p) => p.id)).toEqual(["download"]);
    expect(found({ freezes: 3 }).map((p) => p.id)).toEqual(["download"]);
    expect(found({ limitedBy: "bandwidth" }).map((p) => p.id)).toEqual(["upload"]);
  });

  it("tells a busy device from a slow network", () => {
    expect(found({ limitedBy: "cpu" }, { ...on, blurOn: true })[0]).toMatchObject({ id: "device", fixes: ["no-blur", "smaller-video"] });
  });

  it("offers only fixes that would change something", () => {
    expect(found({ uploadLoss: 0.2 }, { ...on, cameraOn: false })[0]?.fixes).toEqual([]);
    const applied = new Set<FixId>(["smaller-video"]);
    expect(found({ uploadLoss: 0.2 }, { ...on, applied })[0]?.fixes).toEqual(["camera-off"]);
  });

  it("puts a dropped connection above everything else, and reports delay and weakness", () => {
    expect(found({ reconnecting: true, uploadLoss: 0.5 }).map((p) => p.id)).toEqual(["reconnecting"]);
    expect(found({ roundTripMs: 600 }).map((p) => p.id)).toEqual(["delay"]);
    expect(found({ quality: "poor" }).map((p) => p.id)).toEqual(["weak"]);
  });

  it("measures loss from running totals, ignoring tiny or restarted counts", () => {
    expect(lossBetween({ lost: 10, total: 100 }, { lost: 20, total: 200 })).toBeCloseTo(0.1);
    expect(lossBetween({ lost: 0, total: 0 }, { lost: 5, total: 10 })).toBeNull();
    expect(lossBetween({ lost: 9, total: 900 }, { lost: 0, total: 100 })).toBeNull();
  });
});
