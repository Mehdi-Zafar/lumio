import { Button, TextField } from "@lumio/ui";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { AuthLayout, FormError } from "@/components/AuthLayout";
import { GoogleButton } from "@/components/GoogleButton";
import { authClient } from "@/lib/auth-client";
import { useAppConfig } from "@/lib/use-app-config";

const Search = z.object({ redirect: z.string().startsWith("/").optional().catch(undefined) });

const SignUpForm = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(60),
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Use at least 8 characters for your password."),
});

export const Route = createFileRoute("/sign-up")({
  validateSearch: Search,
  component: SignUp,
});

function SignUp() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const config = useAppConfig();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = SignUpForm.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        errors[String(issue.path[0])] ??= issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setPending(true);
    setError(null);
    const result = await authClient.signUp.email({ ...parsed.data, callbackURL: redirect ?? "/" });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "We could not create your account.");
      return;
    }
    // Where an address must be confirmed first, there is no session yet.
    if (config.data?.emailVerification) {
      setConfirm(parsed.data.email);
      return;
    }
    await navigate({ to: redirect ?? "/" });
  }

  if (confirm) {
    return (
      <AuthLayout title="Check your mail" subtitle={`We sent a link to ${confirm}. Open it to finish creating your account.`}>
        <Link to="/sign-in" search={{ redirect }} className="text-14 font-medium text-accent-text hover:underline">
          Back to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your account" subtitle="Free to start. Guests can always join without one.">
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <FormError message={error} />
        <TextField label="Name" name="name" autoComplete="name" error={fieldErrors.name} required />
        <TextField label="Email" name="email" type="email" autoComplete="email" error={fieldErrors.email} required />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters."
          error={fieldErrors.password}
          required
        />
        <Button type="submit" variant="accent" loading={pending}>
          Create account
        </Button>
      </form>
      <GoogleButton callbackPath={redirect ?? "/"} />
      <p className="text-14 text-muted">
        Already have an account?{" "}
        <Link to="/sign-in" search={{ redirect }} className="font-medium text-accent-text hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
