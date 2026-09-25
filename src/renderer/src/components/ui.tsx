import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { LoaderCircle } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export function Button({ className, variant = 'primary', loading, disabled, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; loading?: boolean }) {
  const variants = { primary: 'bg-violet-500 text-white shadow-[0_8px_24px_rgba(139,92,246,.22)] hover:bg-violet-400', secondary: 'border border-white/10 bg-white/[.045] text-slate-100 hover:bg-white/[.08]', ghost: 'text-slate-400 hover:bg-white/[.05] hover:text-white', danger: 'bg-rose-500/12 text-rose-300 hover:bg-rose-500/20' };
  // `disabled` used to stay inside `...props` and was spread after the computed value, so an
  // explicit `disabled={false}` from a caller overrode the loading state and left the button
  // clickable while it was working.
  return <button className={cn('inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50', variants[variant], className)} disabled={Boolean(loading) || Boolean(disabled)} {...props}>
    {loading ? <LoaderCircle className="size-4 animate-spin" /> : null}{children}</button>;
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) { return <div className={cn('rounded-2xl border border-white/[.075] bg-[#11141d]/90 shadow-[0_24px_80px_rgba(0,0,0,.2)]', className)} {...props} />; }
export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) { return <input className={cn('h-10 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/10', className)} {...props} />; }

/** A single native select. Four views had their own copy with three different class strings. */
export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn('h-10 w-full rounded-xl border border-white/10 bg-[#0d1017] px-3 text-sm text-slate-200 outline-none focus:border-violet-400/60', className)} {...props}>{children}</select>;
}

export function Label({ children, className, ...props }: HTMLAttributes<HTMLLabelElement> & { children: ReactNode }) {
  return <label className={cn('text-xs font-medium text-slate-500', className)} {...props}>{children}</label>;
}

/**
 * A labelled control. The label element wraps the control so the association is implicit — a
 * sibling `<label>` with no `htmlFor` is announced by screen readers as an unlabelled input, and
 * is unreachable by accessible name.
 */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <Label>{label}<div className="mt-2">{children}</div>{hint ? <p className="mt-1.5 text-[11px] leading-4 text-slate-600">{hint}</p> : null}</Label>;
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'red' | 'violet'; className?: string }) {
  const tones = { neutral: 'bg-white/[.06] text-slate-400', green: 'bg-emerald-400/10 text-emerald-300', amber: 'bg-amber-400/10 text-amber-300', red: 'bg-rose-400/10 text-rose-300', violet: 'bg-violet-400/10 text-violet-300' };
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[.08em]', tones[tone], className)}>{children}</span>;
}
export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center"><div className="mb-4 grid size-12 place-items-center rounded-2xl bg-violet-400/10 text-violet-300">{icon}</div><h3 className="text-base font-semibold text-white">{title}</h3><p className="mt-2 max-w-md text-sm leading-6 text-slate-500">{text}</p>{action ? <div className="mt-5">{action}</div> : null}</div>;
}

export function Spinner({ label }: { label: string }) {
  return <div className="flex min-h-64 items-center justify-center gap-3 text-sm text-slate-500"><LoaderCircle className="size-5 animate-spin text-violet-300" />{label}</div>;
}
