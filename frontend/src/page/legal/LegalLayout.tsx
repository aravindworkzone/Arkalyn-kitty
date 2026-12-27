import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../../components/ui";

export const SUPPORT_EMAIL = "aravind.workzone@gmail.com";

export const SupportEmail = ({ subject }: { subject?: string }) => (
  <a
    href={`mailto:${SUPPORT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`}
    className="font-medium text-brand-600 dark:text-brand-400 hover:underline break-all"
  >
    {SUPPORT_EMAIL}
  </a>
);

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-3">
    <h2 className="text-lg font-semibold text-fg">{title}</h2>
    {children}
  </section>
);

export const List = ({ items }: { items: ReactNode[] }) => (
  <ul className="list-disc space-y-2 pl-5">
    {items.map((item, i) => (
      <li key={i}>{item}</li>
    ))}
  </ul>
);

/** Shell for the public legal pages. Reachable signed out: Google Play links to them. */
export default function LegalLayout({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · Arkalyn Kitty`;
    window.scrollTo(0, 0);
    return () => {
      document.title = previous;
    };
  }, [title]);

  return (
    <div className="min-h-screen bg-surface text-fg font-sans antialiased">
      <header className="border-b border-line pt-safe">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-5">
          <Link to="/" aria-label="Arkalyn Kitty home">
            <Logo variant="word" className="h-9 w-24 rounded-md" />
          </Link>
          <nav className="flex gap-4 text-sm text-fg-muted">
            <Link to="/privacy" className="hover:text-fg">Privacy</Link>
            <Link to="/delete-account" className="hover:text-fg">Delete account</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-5 py-12 text-sm leading-relaxed text-fg-muted">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-fg">{title}</h1>
          <p className="mt-2 text-xs">Last updated: {updated}</p>
        </div>
        {children}
      </main>
    </div>
  );
}
