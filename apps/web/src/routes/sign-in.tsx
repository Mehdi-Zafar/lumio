import { Button, TextField } from "@lumio/ui";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { AuthLayout, FormError } from "@/components/AuthLayout";
import { GoogleButton } from "@/components/GoogleButton";
import { authClient } from "@/lib/auth-client";
import { useAppConfig } from "@/lib/use-app-config";

const Search = z.object({ redirect: z.string().startsWith("/").optional().catch(undefined) });

export const Route = createFileRoute("/sign-in")({
  validateSearch: Search,
  component: SignIn,
});

function SignIn() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const config = useAppConfig();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await authClient.signIn.email({
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    });
    setPending(false);
    if (result.error) {
      setError(
        result.error.code === "EMAIL_NOT_VERIFIED"
          ? "Confirm your email address first. We have just sent you the link again."
          : (result.error.message ?? "We could not sign you in. Check your email and password."),
      );
      return;
    }
    await navigate({ to: redirect ?? "/" });
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to start and schedule meetings.">
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <FormError message={error} />
        <TextField label="Email" name="email" type="email" autoComplete="email" required />
        <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
        {config.data?.passwordReset ? (
          <Link to="/forgot-password" className="self-start text-14 font-medium text-accent-text hover:underline">
            Forgot your password?
          </Link>
        ) : null}
        <Button type="submit" variant="accent" loading={pending}>
          Sign in
        </Button>
      </form>
      <GoogleButton callbackPath={redirect ?? "/"} />
      <p className="text-14 text-muted">
        New to Lumio?{" "}
        <Link to="/sign-up" search={{ redirect }} className="font-medium text-accent-text hover:underline">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
