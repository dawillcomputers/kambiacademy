import React from 'react';
import { Link } from 'react-router-dom';
import { LibraryBook, priceLabel } from './types';

const palettes = [
  'from-indigo-500 to-violet-600',
  'from-sky-500 to-indigo-600',
  'from-emerald-500 to-teal-600',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
  'from-slate-600 to-slate-800',
];

export const BookCover: React.FC<{ book: Pick<LibraryBook, 'id' | 'title' | 'author' | 'cover_url'>; className?: string }> = ({ book, className = '' }) =>
  book.cover_url ? (
    <img src={book.cover_url} alt={`Cover of ${book.title}`} loading="lazy" className={`aspect-[2/3] w-full rounded-xl object-cover shadow-md ${className}`} />
  ) : (
    <div className={`flex aspect-[2/3] w-full flex-col justify-between rounded-xl bg-gradient-to-br p-3 text-white shadow-md ${palettes[book.id % palettes.length]} ${className}`}>
      <span className="text-[10px] font-semibold uppercase tracking-widest opacity-80">Kambi Library</span>
      <div>
        <p className="line-clamp-4 font-display text-base font-bold leading-tight">{book.title}</p>
        {book.author && <p className="mt-1 line-clamp-1 text-xs opacity-80">{book.author}</p>}
      </div>
    </div>
  );

export const Stars: React.FC<{ value: number; count?: number; size?: string }> = ({ value, count, size = 'text-xs' }) => (
  <span className={`inline-flex items-center gap-1 ${size} text-amber-500`} aria-label={`Rated ${value} out of 5`}>
    {[1, 2, 3, 4, 5].map((i) => (
      <span key={i} className={i <= Math.round(value) ? '' : 'text-slate-300'}>★</span>
    ))}
    {count !== undefined && <span className="text-slate-500">({count})</span>}
  </span>
);

export const ProgressBar: React.FC<{ percent: number; className?: string }> = ({ percent, className = '' }) => (
  <div className={`h-1.5 w-full overflow-hidden rounded-full bg-slate-200 ${className}`}>
    <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
  </div>
);

export const BookCard: React.FC<{ book: LibraryBook; showProgress?: boolean }> = ({ book, showProgress }) => (
  <Link to={`/library/book/${book.id}`} className="group block w-full animate-fade-in-up">
    <div className="relative transition duration-300 group-hover:-translate-y-1 group-hover:drop-shadow-xl">
      <BookCover book={book} />
      <span className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase shadow ${book.isFree ? 'bg-emerald-500 text-white' : book.owned ? 'bg-indigo-600 text-white' : 'bg-white/95 text-slate-900'}`}>
        {book.owned && !book.isFree ? 'Owned' : priceLabel(book)}
      </span>
    </div>
    <div className="mt-2.5">
      <p className="line-clamp-2 text-sm font-semibold text-slate-900 group-hover:text-indigo-700">{book.title}</p>
      {book.author && <p className="line-clamp-1 text-xs text-slate-500">{book.author}</p>}
      {book.rating_count > 0 && <Stars value={book.rating_avg} count={book.rating_count} />}
      {showProgress && book.progress && (
        <div className="mt-1.5">
          <ProgressBar percent={book.progress.percent} />
          <p className="mt-1 text-[11px] text-slate-500">
            {book.progress.finished_at ? 'Finished' : `${Math.round(book.progress.percent)}% · page ${book.progress.current_page}`}
          </p>
        </div>
      )}
    </div>
  </Link>
);

export const BookRail: React.FC<{ title: string; books: LibraryBook[]; to?: string; showProgress?: boolean }> = ({ title, books, to, showProgress }) => {
  if (!books.length) return null;
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-end justify-between gap-4">
        <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">{title}</h2>
        {to && <Link to={to} className="text-sm font-semibold text-indigo-600 hover:text-indigo-800">See all →</Link>}
      </div>
      <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        {books.map((b) => (
          <div key={b.id} className="w-32 shrink-0 snap-start sm:w-40">
            <BookCard book={b} showProgress={showProgress} />
          </div>
        ))}
      </div>
    </section>
  );
};

export const BookGrid: React.FC<{ books: LibraryBook[]; showProgress?: boolean }> = ({ books, showProgress }) => (
  <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
    {books.map((b) => <BookCard key={b.id} book={b} showProgress={showProgress} />)}
  </div>
);

export const EmptyState: React.FC<{ title: string; body?: string; action?: React.ReactNode }> = ({ title, body, action }) => (
  <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
    <div className="text-4xl">📚</div>
    <p className="mt-3 font-semibold text-slate-800">{title}</p>
    {body && <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{body}</p>}
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const Notice: React.FC<{ kind: 'error' | 'success'; children: React.ReactNode }> = ({ kind, children }) => (
  <div className={`mb-4 rounded-xl border px-4 py-3 text-sm font-medium ${kind === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{children}</div>
);

export const SkeletonGrid: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="animate-pulse">
        <div className="aspect-[2/3] rounded-xl bg-slate-200" />
        <div className="mt-2 h-3 w-3/4 rounded bg-slate-200" />
        <div className="mt-1 h-3 w-1/2 rounded bg-slate-100" />
      </div>
    ))}
  </div>
);
