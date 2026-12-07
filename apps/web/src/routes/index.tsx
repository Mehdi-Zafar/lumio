import { createFileRoute, Link } from "@tanstack/react-router";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  return (
    <main className="grid min-h-dvh place-items-center pad-screen">
      <div className="flex max-w-md flex-col items-start gap-6">
        <p className="font-display text-22 text-accent-text">Lumio</p>
        <h1 className="text-40">Light on the speaker.</h1>
        <ThemeSwitcher />
        <Link to="/styleguide" className="font-medium text-accent-text underline-offset-4 hover:underline">
          Design tokens
        </Link>
      </div>
    </main>
  );
}
