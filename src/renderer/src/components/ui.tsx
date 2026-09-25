import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export function Button({ className, variant = 'primary', loading, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; loading?: boolean }) {
  const variants = { primary: 'bg-violet-500 text-white shadow-[0_8px_24px_rgba(139,92,246,.22)] hover:bg-violet-400', secondary: 'border border-white/10 bg-white/[.045] text-slate-100 hover:bg-white/[.08]', ghost: 'text-slate-400 hover:bg-white/[.05] hover:text-white', danger: 'bg-rose-500/12 text-rose-300 hover:bg-rose-500/20' };
  return <button className={cn('inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50', variants[variant], className)} disabled={loading || props.disabled} {...props}>
    {loading ? <LoaderCircle className="size-4 animate-spin" /> : null}{children}</button>;
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) { return <div className={cn('rounded-2xl border border-white/[.075] bg-[#11141d]/90 shadow-[0_24px_80px_rgba(0,0,0,.2)]', className)} {...props} />; }
export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) { return <input className={cn('h-10 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/10', className)} {...props} />; }
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'red' | 'violet' }) {
  const tones = { neutral: 'bg-white/[.06] text-slate-400', green: 'bg-emerald-400/10 text-emerald-300', amber: 'bg-amber-400/10 text-amber-300', red: 'bg-rose-400/10 text-rose-300', violet: 'bg-violet-400/10 text-violet-300' };
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[.08em]', tones[tone])}>{children}</span>;
}
export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center"><div className="mb-4 grid size-12 place-items-center rounded-2xl bg-violet-400/10 text-violet-300">{icon}</div><h3 className="text-base font-semibold text-white">{title}</h3><p className="mt-2 max-w-md text-sm leading-6 text-slate-500">{text}</p>{action ? <div className="mt-5">{action}</div> : null}</div>;
}
