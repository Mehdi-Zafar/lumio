import { describe, expect, it } from "vitest";
import { bodyForEditing, encodeMentions, plainText } from "./plain-text";

const mentions = [{ id: "u_1", name: "Sara Ahmed" }];

describe("plainText", () => {
  it("shows mentions as names and strips markdown", () => {
    expect(plainText({ body: "**Hi** <@u_1>, see `this`", mentions })).toBe("Hi @Sara Ahmed, see this");
  });

  it("shortens code blocks unless asked to keep them", () => {
    const message = { body: "Try:\n```ts\nconst x = 1;\n```", mentions: [] };
    expect(plainText(message)).toBe("Try: [code]");
    expect(plainText(message, 140, { keepCode: true })).toBe("Try: const x = 1;");
  });

  it("truncates long text with an ellipsis", () => {
    expect(plainText({ body: "a".repeat(20), mentions: [] }, 10)).toBe(`${"a".repeat(9)}…`);
  });
});

describe("mention round trip", () => {
  it("turns tokens into names for editing and back again", () => {
    const { text, mentions: picked } = bodyForEditing({ body: "Ping <@u_1> now", mentions });
    expect(text).toBe("Ping @Sara Ahmed now");
    expect(encodeMentions(text, picked)).toBe("Ping <@u_1> now");
  });

  it("prefers the longest name and leaves partial words alone", () => {
    const picked = new Map([
      ["Sara", "u_2"],
      ["Sara Ahmed", "u_1"],
    ]);
    expect(encodeMentions("@Sara Ahmed and @Sara and @Sarah", picked)).toBe("<@u_1> and <@u_2> and @Sarah");
  });
});
