import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { BookCover, BookRail, EmptyState, Notice, ProgressBar, SkeletonGrid } from './shared';
import { LibraryBook, LibraryCategory, priceLabel } from './types';

interface HomeData {
  featured: LibraryBook[];
  newest: LibraryBook[];
  popular: LibraryBook[];
  free: LibraryBook[];
  categories: LibraryCategory[];
  continueReading: LibraryBook[];
  total: number;
}

const LibraryHome: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState('');
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    api.libraryHome().then(setData).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the library.'));
  }, [user?.id]);

  const spotlight = data ? (data.featured.length ? data.featured : data.newest.slice(0, 4)) : [];
  useEffect(() => {
    if (spotlight.length < 2) return;
    const t = window.setInterval(() => setSlide((s) => (s + 1) % spotlight.length), 6000);
    return () => window.clearInterval(t);
  }, [spotlight.length]);

  const hero = spotlight[slide % Math.max(1, spotlight.length)];
  const categories = (data?.categories || []).filter((c) => c.book_count > 0);

  return (
    <div>
      <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-indigo-950 via-indigo-900 to-violet-900 px-6 py-10 text-white shadow-xl sm:px-10 sm:py-12">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-violet-500/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 h-72 w-72 rounded-full bg-sky-400/20 blur-3xl" />
        <div className="relative grid items-center gap-8 md:grid-cols-[1.4fr_1fr]">
          <div className="animate-fade-in-up">
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-indigo-200">Kambi Library</p>
            <h1 className="mt-3 font-display text-3xl font-bold leading-tight sm:text-5xl">Read, learn and grow, one book at a time.</h1>
            <p className="mt-4 max-w-xl text-indigo-100">
              {data?.total ? `${data.total} books` : 'Books'} across technology, business, finance and more. Free titles to start, premium reads to keep, and your place saved on every device.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/library/browse" className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-indigo-900 shadow hover:bg-indigo-50">Browse all books</Link>
              {user ? (
                <Link to="/library/me" className="rounded-full border border-white/30 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10">My Library</Link>
              ) : (
                <Link to="/signup" className="rounded-full border border-white/30 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10">Create a free account</Link>
              )}
            </div>
          </div>
          {hero && (
            <Link key={hero.id} to={`/library/book/${hero.id}`} className="group mx-auto flex w-full max-w-sm animate-fade-in items-center gap-4 rounded-2xl bg-white/10 p-4 backdrop-blur transition hover:bg-white/15">
              <div className="w-24 shrink-0 transition group-hover:-rotate-2 group-hover:scale-105 sm:w-28"><BookCover book={hero} /></div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-indigo-200">{data?.featured.length ? 'Featured' : 'New in'}</p>
                <p className="mt-1 line-clamp-2 font-display text-lg font-bold">{hero.title}</p>
                {hero.author && <p className="text-sm text-indigo-100">{hero.author}</p>}
                <p className="mt-2 inline-block rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold">{hero.owned && !hero.isFree ? 'Owned' : priceLabel(hero)}</p>
              </div>
            </Link>
          )}
        </div>
        {spotlight.length > 1 && (
          <div className="relative mt-6 flex justify-center gap-2 md:justify-end">
            {spotlight.map((b, i) => (
              <button key={b.id} aria-label={`Show ${b.title}`} onClick={() => setSlide(i)} className={`h-2 rounded-full transition-all ${i === slide % spotlight.length ? 'w-6 bg-white' : 'w-2 bg-white/40'}`} />
            ))}
          </div>
        )}
      </section>

      {error && <div className="mt-6"><Notice kind="error">{error}</Notice></div>}
      {!data && !error && <div className="mt-10"><SkeletonGrid /></div>}

      {data && (
        <>
          {data.continueReading.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-4 font-display text-xl font-bold text-slate-900 sm:text-2xl">Continue reading</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.continueReading.map((b) => (
                  <Link key={b.id} to={`/library/read/${b.id}`} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                    <div className="w-14 shrink-0"><BookCover book={b} /></div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-1 font-semibold text-slate-900">{b.title}</p>
                      <p className="text-xs text-slate-500">Page {b.progress?.current_page}{b.progress?.total_pages ? ` of ${b.progress.total_pages}` : ''}</p>
                      <ProgressBar percent={b.progress?.percent || 0} className="mt-2" />
                    </div>
                    <span className="text-sm font-semibold text-indigo-600">Resume</span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {categories.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-4 font-display text-xl font-bold text-slate-900 sm:text-2xl">Explore by category</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {categories.map((c) => (
                  <Link key={c.id} to={`/library/category/${c.slug}`} className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md">
                    <span className="text-2xl transition group-hover:scale-110">{c.icon || '📘'}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900">{c.name}</span>
                      <span className="text-xs text-slate-500">{c.book_count} {c.book_count === 1 ? 'book' : 'books'}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <BookRail title="New arrivals" books={data.newest} to="/library/browse?sort=newest" />
          <BookRail title="Popular with readers" books={data.popular} to="/library/browse?sort=popular" />
          <BookRail title="Free to read" books={data.free} to="/library/browse?price=free" />

          {data.total === 0 && (
            <div className="mt-10"><EmptyState title="The shelves are being stocked" body="New books are on their way. Check back soon." /></div>
          )}

        </>
      )}
    </div>
  );
};

export default LibraryHome;
