// Load test of the API: many guests open a meeting link, join, and exchange chat messages at the same time.
//   node deploy/load/api.mjs https://meet.example.com 50
// Guest sign-ins are limited per address, so raise AUTH_RATE_LIMIT_SCALE on the server under test for the run, and
// put it back to 1 afterwards. Creates one account and one meeting on that server.
const [origin = "http://localhost:5173", countText = "50", messagesText = "5"] = process.argv.slice(2);
const people = Number(countText);
const messages = Number(messagesText);
const timings = new Map();
const failures = new Map();

/** A browser's worth of cookies. */
function client() {
  const cookies = new Map();
  return async function call(name, method, path, body) {
    const started = performance.now();
    const response = await fetch(origin + path, {
      method,
      headers: {
        origin,
        cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; "),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const at = pair.indexOf("=");
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const text = await response.text();
    if (!response.ok) {
      const key = `${name}: ${response.status}`;
      failures.set(key, (failures.get(key) ?? 0) + 1);
      throw new Error(`${key} ${text.slice(0, 200)}`);
    }
    timings.set(name, [...(timings.get(name) ?? []), performance.now() - started]);
    return text ? JSON.parse(text) : null;
  };
}

const host = client();
const email = `load-${Date.now()}@example.com`;
await host("host sign-up", "POST", "/api/auth/sign-up/email", { name: "Load Host", email, password: crypto.randomUUID() });
const meeting = await host("create meeting", "POST", "/api/meetings", {});
await host("host join", "POST", `/api/meetings/${meeting.code}/join`, { displayName: "Load Host" });

async function guest(index) {
  const call = client();
  await call("guest sign-in", "POST", "/api/auth/sign-in/anonymous", {});
  await call("meeting summary", "GET", `/api/meetings/${meeting.code}`);
  const joined = await call("join", "POST", `/api/meetings/${meeting.code}/join`, { displayName: `Guest ${index}` });
  for (let sent = 0; sent < messages; sent += 1) {
    await call("send message", "POST", `/api/conversations/${joined.conversationId}/messages`, {
      body: `Message ${sent} from guest ${index}`,
      clientId: crypto.randomUUID(),
    });
    await call("read messages", "GET", `/api/conversations/${joined.conversationId}/messages`);
  }
}

const started = performance.now();
const results = await Promise.allSettled(Array.from({ length: people }, (_unused, index) => guest(index + 1)));
const failed = results.filter((result) => result.status === "rejected");
console.log(`${people - failed.length} of ${people} guests finished in ${((performance.now() - started) / 1000).toFixed(1)} s\n`);

const at = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))].toFixed(0).padStart(7);
console.log(`${"milliseconds".padEnd(18)}  count    p50    p95    max`);
for (const [name, values] of timings) {
  const sorted = values.sort((a, b) => a - b);
  console.log(`${name.padEnd(18)}${String(sorted.length).padStart(7)}${at(sorted, 0.5)}${at(sorted, 0.95)}${at(sorted, 1)}`);
}
for (const [name, count] of failures) {
  console.log(`FAILED ${count} x ${name}`);
}
if (failed.length > 0) {
  console.log(String(failed[0].reason));
  process.exitCode = 1;
}
