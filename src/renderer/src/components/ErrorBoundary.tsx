import { Component, type ErrorInfo, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, Card } from './ui';

interface State { error: Error | null }

/**
 * Without this, any render-time throw left the window blank with no way back and no clue.
 * A crash here means a data problem, not a lost database — the local SQLite file is untouched
 * and restarting the app still works.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[counterfolio] renderer crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <div className="flex min-h-screen items-center justify-center bg-[#080a0f] p-8 text-slate-100">
      <Card className="max-w-xl p-6">
        <div className="flex items-start gap-4">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-400/10 text-rose-300"><TriangleAlert className="size-5" /></div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-white">Counterfolio hit an unexpected error</h1>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Your local data is untouched — this is a display problem, not a lost database. Restarting the app
              normally recovers. If it repeats, the details below identify what went wrong.
            </p>
            <pre className="mt-4 max-h-40 overflow-auto rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-slate-400">
              {this.state.error.message}
            </pre>
            <div className="mt-5 flex gap-2">
              <Button onClick={() => this.setState({ error: null })}>Try again</Button>
              <Button variant="secondary" onClick={() => window.location.reload()}>Reload</Button>
            </div>
          </div>
        </div>
      </Card>
    </div>;
  }
}
