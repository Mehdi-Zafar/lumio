import { Button, TextField } from "@lumio/ui";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { AuthLayout, FormError } from "@/components/AuthLayout";
import { authClient } from "@/lib/auth-client";

const Search = z.object({ token: z.string().max(200).optional().catch(undefined), error: z.string().optional().catch(undefined) });

export const Route = createFileRoute("/reset-password")({
  validateSearch: Search,
  component: ResetPassword,
});

function ResetPassword() {
  const { token, error: linkError } = Route.useSearch();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const usable = Boolean(token) && !linkError;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    if (password.length < 8) {
      setError("Use at least 8 characters for your password.");
      return;
    }
    setPending(true);
    setError(null);
    const result = await authClient.resetPassword({ newPassword: password, token: token ?? "" });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "That link no longer works. Ask for a new one.");
      return;
    }
    await navigate({ to: "/sign-in" });
  }

  return (
    <AuthLayout title="Set a new password" subtitle="Every device signed in to your account will be signed out.">
      {usable ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <FormError message={error} />
          <TextField label="New password" name="password" type="password" autoComplete="new-password" hint="At least 8 characters." required />
          <Button type="submit" variant="accent" loading={pending}>
            Save password
          </Button>
        </form>
      ) : (
        <p role="alert" className="rounded-control border border-danger px-4 py-3 text-14">
          This link has expired or was already used.
        </p>
      )}
      <p className="text-14 text-muted">
        <Link to="/forgot-password" className="font-medium text-accent-text hover:underline">
          Ask for a new link
        </Link>
      </p>
    </AuthLayout>
  );
}
