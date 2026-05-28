import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Loader2, Moon, Sun } from "lucide-react";
import type { Theme } from "./theme";

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`panel p-5 ${className}`.trim()}>{children}</div>;
}

export function PanelHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="panel-header">
      <div>
        <h3 className="panel-title">{title}</h3>
        {subtitle ? <p className="panel-subtitle">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  const isDark = theme === "dark";
  return (
    <button
      type="button"
      onClick={onToggle}
      className="btn-icon"
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Light mode" : "Dark mode"}
    >
      {isDark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "default" | "amber" | "emerald" | "sky";
  icon?: ReactNode;
}) {
  const valueTone =
    tone === "amber"
      ? "text-amber-400"
      : tone === "emerald"
        ? "text-emerald-400"
        : tone === "sky"
          ? "text-sky-400"
          : "text-[rgb(var(--text-primary))]";

  return (
    <div className="panel p-4 flex items-start gap-3">
      {icon ? <div className="mt-0.5 text-slate-500">{icon}</div> : null}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-slate-500 uppercase tracking-wide">{label}</div>
        <div className={`stat-value mt-1 ${valueTone}`}>{value}</div>
        {hint ? <div className="text-[11px] text-slate-500 mt-1">{hint}</div> : null}
      </div>
    </div>
  );
}

export function NavItem({
  active,
  onClick,
  icon,
  label,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  badge?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`nav-item ${active ? "nav-item-active" : ""} ${badge ? "justify-between" : ""}`}
    >
      <span className="flex items-center gap-3 min-w-0">
        {icon}
        <span className="truncate text-left">{label}</span>
      </span>
      {badge}
    </button>
  );
}

export function Btn({
  children,
  onClick,
  disabled,
  variant = "ghost",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "primary" | "ghost" | "subtle";
}) {
  const cls = variant === "primary" ? "btn-primary" : variant === "subtle" ? "btn-subtle" : "btn-ghost";
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cls}>
      {children}
    </button>
  );
}

export function LoadingScreen({ message = "Loading dashboard…" }: { message?: string }) {
  return (
    <div className="h-screen flex flex-col items-center justify-center gap-4 text-slate-400">
      <Loader2 className="w-8 h-8 text-sky-400 animate-spin" />
      <p className="text-sm">{message}</p>
    </div>
  );
}

export function LoadingBlock({ message }: { message: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-slate-500 py-8 justify-center">
      <Loader2 className="w-4 h-4 animate-spin text-sky-500/80" />
      {message}
    </div>
  );
}

export function TableWrap({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="panel overflow-hidden p-0">
      <div className="overflow-x-auto custom-scrollbar">{children}</div>
      {footer ? (
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800/80 bg-slate-50/80 dark:bg-slate-900/50">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

export function PaginationBar({
  label,
  page,
  totalPages,
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
}: {
  label: string;
  page: number;
  totalPages: number;
  onPrev: () => void;
  onNext: () => void;
  prevDisabled: boolean;
  nextDisabled: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span className="text-slate-500">{label}</span>
      <div className="flex items-center gap-2">
        <Btn variant="ghost" disabled={prevDisabled} onClick={onPrev}>
          <ChevronLeft size={16} /> Prev
        </Btn>
        <span className="px-3 py-1.5 font-mono text-xs text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-700/50">
          {page} / {totalPages}
        </span>
        <Btn variant="ghost" disabled={nextDisabled} onClick={onNext}>
          Next <ChevronRight size={16} />
        </Btn>
      </div>
    </div>
  );
}
