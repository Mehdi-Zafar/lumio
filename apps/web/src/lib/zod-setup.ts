import { config } from "zod";

// Zod tries `new Function` once to see whether it may compile validators. The content security policy refuses that
// (deploy/security-headers.mjs), which is harmless but is reported as a violation, so it is told not to try.
config({ jitless: true });
