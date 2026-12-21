import nodemailer from "nodemailer";
import type { Config } from "../config";

type Log = { warn: (details: object, message: string) => void };

export type Mail = { to: string; subject: string; text: string };

/** Outgoing account mail over SMTP. Without `SMTP_URL` nothing that needs mail is offered. */
export function createMailer(config: Config, log: Log) {
  const transport = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : null;

  /**
   * Sends in the background: how long a mail server takes must not tell a visitor whether an address has an
   * account. Failures are logged without the address or the link.
   */
  function send(mail: Mail): void {
    if (!transport) {
      return;
    }
    transport.sendMail({ from: config.EMAIL_FROM, ...mail }).catch((error: unknown) => {
      log.warn({ code: (error as { code?: string }).code ?? "unknown" }, "email could not be sent");
    });
  }

  return { enabled: transport !== null, send, close: () => transport?.close() };
}

export type Mailer = ReturnType<typeof createMailer>;
