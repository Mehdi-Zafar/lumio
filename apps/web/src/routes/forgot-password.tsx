import { Button, TextField } from "@lumio/ui";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { AuthLayout, FormError } from "@/components/AuthLayout";
import { authClient } from "@/lib/auth-client";
import { useAppConfig } from "@/lib/use-app-config";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPassword,
});

function ForgotPassword() {
  const config = useAppConfig();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setPending(true);
    setError(null);
    const result = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "We could not send the link. Try again in a few minutes.");
      return;
    }
    setSentTo(email);
  }

  return (
    <AuthLayout title="Forgot your password?" subtitle="We will mail you a link to set a new one.">
      {config.data && !config.data.passwordReset ? (
        <p className="text-16 text-muted">This server cannot send mail, so passwords cannot be reset here. Ask whoever runs it.</p>
      ) : sentTo ? (
        <p role="status" className="rounded-control border border-teal px-4 py-3 text-14">
          If {sentTo} has a Lumio account, a link is on its way. It works once, for one hour.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <FormError message={error} />
          <TextField label="Email" name="email" type="email" autoComplete="email" required />
          <Button type="submit" variant="accent" loading={pending}>
            Send the link
          </Button>
        </form>
      )}
      <p className="text-14 text-muted">
        <Link to="/sign-in" className="font-medium text-accent-text hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
