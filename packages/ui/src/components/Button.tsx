import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "../cn";

export type ButtonVariant = "default" | "accent" | "danger" | "ghost" | "outline";
export type ButtonSize = "sm" | "md" | "lg";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  /** Renders the button in its "on" state (e.g. hand raised). Sets aria-pressed. */
  pressed?: boolean;
  loading?: boolean;
};

const variants: Record<ButtonVariant, string> = {
  default: "bg-raised text-text hover:bg-raised-hover",
  accent: "bg-accent text-on-accent hover:brightness-105",
  danger: "bg-danger text-on-danger hover:brightness-110",
  ghost: "bg-transparent text-text hover:bg-raised",
  outline: "bg-transparent text-text border border-line hover:bg-raised",
};

const sizes: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 text-13",
  md: "min-h-11 px-4 text-14",
  lg: "min-h-11 px-5 text-16",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "default", size = "md", icon, pressed, loading, className, children, disabled, type, ...rest },
  ref,
) {
  const pressedStyle = pressed === true ? "bg-accent text-on-accent hover:bg-accent" : undefined;
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      aria-pressed={pressed}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(
        "inline-flex select-none items-center justify-center gap-2 rounded-control font-medium",
        "transition-[background-color,color,filter,box-shadow] transition-lumio",
        "disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        sizes[size],
        pressedStyle,
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner /> : icon}
      {children}
    </button>
  );
});

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      className={cn(
        "inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent",
        className,
      )}
    />
  );
}
