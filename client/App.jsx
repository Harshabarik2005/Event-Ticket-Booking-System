import { AccountAccess } from './AccountAccess.jsx';

export default function App() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-stone-200">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <span className="text-lg font-bold tracking-tight text-emerald-950">Event tickets</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-12 sm:py-20">
        <AccountAccess />
      </main>
    </div>
  );
}
