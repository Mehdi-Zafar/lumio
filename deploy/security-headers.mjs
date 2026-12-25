// Prints the Caddy snippet with the web app's security headers. Generated from the built index.html, because the
// content security policy names the inline theme script by its hash and must change whenever the script does.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const html = readFileSync(process.argv[2], "utf8");
const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
const hashes = inline.map((code) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`);

const policy = [
  "default-src 'none'",
  // WebAssembly runs the background effects.
  `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(" ")}`,
  // The whiteboard, the editor and React set inline styles.
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  // Chat pictures and recordings redirect to the file storage.
  "img-src 'self' data: blob: https://{$FILES_DOMAIN}",
  "media-src 'self' blob: https://{$FILES_DOMAIN}",
  "connect-src 'self' https://{$RTC_DOMAIN} wss://{$RTC_DOMAIN}",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

console.log(`header {
	Content-Security-Policy "${policy}"
	Permissions-Policy "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()"
	Referrer-Policy "no-referrer"
	X-Content-Type-Options "nosniff"
	X-Frame-Options "DENY"
	Strict-Transport-Security "max-age=31536000"
	-Server
}`);
