import { describe, expect, it } from "vitest";
import { generateKey, keyCheck, keyFrom, keyFragment } from "./keys";

describe("meeting keys", () => {
  it("are random, long and safe to put in a link", () => {
    const key = generateKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateKey()).not.toBe(key);
  });

  it("are found in a link, a fragment or on their own", () => {
    const key = generateKey();
    expect(keyFrom(`https://lumio.test/m/abc-defg-hjk#${keyFragment(key)}`)).toBe(key);
    expect(keyFrom(`#key=${key}`)).toBe(key);
    expect(keyFrom(`  ${key}  `)).toBe(key);
    expect(keyFrom("https://lumio.test/m/abc-defg-hjk")).toBeNull();
    expect(keyFrom("too-short")).toBeNull();
  });

  it("give a check value that is stable and is not the key", async () => {
    const key = generateKey();
    const check = await keyCheck(key);
    expect(check).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(check).toBe(await keyCheck(key));
    expect(check).not.toBe(key);
    expect(await keyCheck(generateKey())).not.toBe(check);
  });
});
