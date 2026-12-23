import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { BookCover, BookRail, Notice, ProgressBar, Stars } from './shared';
import { Bookmark, LibraryBook, priceLabel } from './types';

interface Details {
  book: LibraryBook & { publisher: string; published_year: number | null; isbn: string; tags: string[]; category_name: string; category_slug: string };
  reviews: { id: number; rating: number; body: string; created_at: string; reviewer: string; mine: boolean }[];
  related: LibraryBook[];
  me: null | {
    progress: { current_page: number; total_pages: number | null; percent: number; finished_at: string | null } | null;
    bookmarks: Bookmark[];
    saved: boolean;
    shelves: { id: number; name: string; has_book: boolean }[];
  };
}

export const downloadBook = async (book: Pick<LibraryBook, 'id' | 'title' | 'format'>) => {
  const url = await api.fetchBookBlobUrl(book.id);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${book.title}.${book.format === 'file' ? 'pdf' : book.format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};

const BookDetails: React.FC = () => {
  const { id } = useParams();
  const bookId = Number(id);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<Details | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [shelfOpen, setShelfOpen] = useState(false);
  const [newShelf, setNewShelf] = useState('');
  const [rating, setRating] = useState(0);
  const [reviewText, setReviewText] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.bookDetails(bookId);
      setData(res);
      const mine = res.reviews?.find((r: any) => r.mine);
      if (mine) { setRating(mine.rating); setReviewText(mine.body); }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this book.');
    }
  }, [bookId]);

  useEffect(() => { setData(null); void load(); window.scrollTo(0, 0); }, [load, user?.id]);

  const act = async (label: string, body: Record<string, any>, after?: () => void) => {
    setBusy(label);
    setError('');
    try {
      await api.libraryAction({ bookId, ...body });
      after?.();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy('');
    }
  };

  if (error && !data) return <Notice kind="error">{error}</Notice>;
  if (!data) return <div className="animate-pulse py-20 text-center text-slate-400">Loading…</div>;

  const { book, me } = data;
  const progress = me?.progress;
  const canOpen = book.owned;
  const canReadOnline = book.format === 'pdf' && (book.access_type === 'read' || book.isFree || book.owned);

  const requireUser = () => {
    if (!user) { navigate(`/login?redirect=${encodeURIComponent(`/library/book/${bookId}`)}`); return false; }
    return true;
  };

  const read = () => { if (requireUser()) navigate(`/library/read/${bookId}`); };

  const download = async () => {
    if (!requireUser()) return;
    setBusy('download');
    setError('');
    try {
      await api.libraryAction({ action: 'open', bookId });
      await downloadBook(book);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download the book.');
    } finally {
      setBusy('');
    }
  };

  const buy = async () => {
    if (!requireUser()) return;
    setBusy('buy');
    setError('');
    try {
      const res = await api.startBookPurchase(bookId);
      if (res.payment_url) { window.location.href = res.payment_url; return; }
      setError('Could not start checkout.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start checkout.');
    } finally {
      setBusy('');
    }
  };

  const facts: [string, React.ReactNode][] = [
    ['Format', book.format === 'pdf' ? 'PDF' : book.format === 'epub' ? 'EPUB' : 'File'],
    ['Pages', book.pages || '—'],
    ['Language', book.language || 'English'],
    ['Level', book.level || '—'],
    ['Publisher', book.publisher || '—'],
    ['Year', book.published_year || '—'],
  ];
  if (book.isbn) facts.push(['ISBN', book.isbn]);

  return (
    <div>
      <nav className="mb-5 text-xs text-slate-500">
        <Link to="/library" className="hover:text-indigo-600">Library</Link>
        {book.category_slug && (<> <span className="mx-1">/</span> <Link to={`/library/category/${book.category_slug}`} className="hover:text-indigo-600">{book.category_name}</Link></>)}
        <span className="mx-1">/</span> <span className="text-slate-700">{book.title}</span>
      </nav>

      {notice && <Notice kind="success">{notice}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}

      <div className="grid gap-8 md:grid-cols-[260px_1fr] lg:gap-12">
        <div className="mx-auto w-48 animate-scale-in md:w-full">
          <BookCover book={book} className="shadow-2xl shadow-indigo-900/20" />
        </div>

        <div className="animate-fade-in-up">
          {book.category_name && <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">{book.category_name}</p>}
          <h1 className="mt-2 font-display text-3xl font-bold leading-tight text-slate-900 sm:text-4xl">{book.title}</h1>
          {book.subtitle && <p className="mt-1 text-lg text-slate-600">{book.subtitle}</p>}
          {book.author && <p className="mt-2 text-sm text-slate-700">by <span className="font-semibold">{book.author}</span></p>}
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-500">
            {book.rating_count > 0 ? <Stars value={book.rating_avg} count={book.rating_count} size="text-sm" /> : <span>No ratings yet</span>}
            {book.read_count > 0 && <span>· {book.read_count} {book.read_count === 1 ? 'reader' : 'readers'}</span>}
          </div>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-display text-2xl font-bold text-slate-900">{book.owned && !book.isFree ? 'You own this book' : priceLabel(book)}</span>
              {!book.isFree && !book.owned && <span className="text-xs text-slate-500">Charged in Naira at checkout</span>}
            </div>
            {progress && !progress.finished_at && (
              <div className="mt-3 max-w-sm">
                <ProgressBar percent={progress.percent} />
                <p className="mt-1 text-xs text-slate-500">You're on page {progress.current_page}{progress.total_pages ? ` of ${progress.total_pages}` : ''}</p>
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {canOpen ? (
                <>
                  {canReadOnline && (
                    <button onClick={read} className="rounded-full bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow hover:bg-indigo-700">
                      {progress ? (progress.finished_at ? 'Read again' : 'Continue reading') : 'Start reading'}
                    </button>
                  )}
                  {(book.access_type === 'download' || book.format !== 'pdf') && (
                    <button onClick={download} disabled={busy === 'download'} className="rounded-full bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
                      {busy === 'download' ? 'Preparing…' : 'Download'}
                    </button>
                  )}
                </>
              ) : (
                <button onClick={buy} disabled={busy === 'buy'} className="rounded-full bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow hover:bg-indigo-700 disabled:opacity-60">
                  {busy === 'buy' ? 'Starting checkout…' : user ? `Buy for ${priceLabel(book)}` : 'Sign in to buy'}
                </button>
              )}
              {user && (
                <button
                  onClick={() => act('save', { action: me?.saved ? 'unsave' : 'save' }, () => setNotice(me?.saved ? 'Removed from saved.' : 'Saved for later.'))}
                  disabled={busy === 'save'}
                  className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:border-indigo-400"
                >
                  {me?.saved ? '♥ Saved' : '♡ Save for later'}
                </button>
              )}
              {user && (
                <div className="relative">
                  <button onClick={() => setShelfOpen((o) => !o)} className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:border-indigo-400">
                    + Add to shelf
                  </button>
                  {shelfOpen && (
                    <div className="absolute left-0 z-20 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
                      {(me?.shelves || []).length === 0 && <p className="px-1 pb-2 text-xs text-slate-500">You have no shelves yet.</p>}
                      {(me?.shelves || []).map((s) => (
                        <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                          <input type="checkbox" checked={s.has_book} onChange={() => act(`shelf-${s.id}`, { action: s.has_book ? 'shelf_remove' : 'shelf_add', shelfId: s.id })} />
                          {s.name}
                        </label>
                      ))}
                      <form
                        className="mt-2 flex gap-2 border-t border-slate-100 pt-2"
                        onSubmit={(e) => { e.preventDefault(); if (newShelf.trim()) void act('shelf-new', { action: 'shelf_create', name: newShelf }, () => setNewShelf('')); }}
                      >
                        <input value={newShelf} onChange={(e) => setNewShelf(e.target.value)} placeholder="New shelf name" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
                        <button className="rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white">Add</button>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </div>
            {book.format === 'epub' && canOpen && <p className="mt-3 text-xs text-slate-500">EPUB books download to your device. Open them in any e-book app.</p>}
          </div>

          {book.description && (
            <section className="mt-8">
              <h2 className="font-display text-lg font-bold text-slate-900">About this book</h2>
              <p className="mt-2 whitespace-pre-line leading-7 text-slate-700">{book.description}</p>
            </section>
          )}

          <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 px-4 py-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{k}</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>

          {book.tags.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {book.tags.map((t) => (
                <Link key={t} to={`/library/browse?q=${encodeURIComponent(t)}`} className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">#{t}</Link>
              ))}
            </div>
          )}

          {me && me.bookmarks.length > 0 && (
            <section className="mt-8">
              <h2 className="font-display text-lg font-bold text-slate-900">Your bookmarks</h2>
              <ul className="mt-3 space-y-2">
                {me.bookmarks.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm">
                    <Link to={`/library/read/${bookId}?page=${b.page}`} className="min-w-0 text-slate-800 hover:text-indigo-700">
                      <span className="font-semibold">Page {b.page}</span>{b.note && <span className="text-slate-500"> · {b.note}</span>}
                    </Link>
                    <button onClick={() => act(`bm-${b.id}`, { action: 'unbookmark', bookmarkId: b.id })} className="text-xs text-slate-400 hover:text-rose-600">Remove</button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-10">
            <h2 className="font-display text-lg font-bold text-slate-900">Reviews</h2>
            {user && progress && (
              <form
                className="mt-3 rounded-2xl border border-slate-200 bg-white p-4"
                onSubmit={(e) => { e.preventDefault(); void act('review', { action: 'review', rating, body: reviewText }, () => setNotice('Thanks for your review.')); }}
              >
                <p className="text-sm font-semibold text-slate-800">Your rating</p>
                <div className="mt-1 flex gap-1 text-2xl">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <button type="button" key={i} aria-label={`${i} stars`} onClick={() => setRating(i)} className={i <= rating ? 'text-amber-500' : 'text-slate-300 hover:text-amber-300'}>★</button>
                  ))}
                </div>
                <textarea value={reviewText} onChange={(e) => setReviewText(e.target.value)} rows={3} maxLength={2000} placeholder="What did you think? (optional)" className="mt-3 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900" />
                <button disabled={!rating || busy === 'review'} className="mt-2 rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {data.reviews.some((r) => r.mine) ? 'Update review' : 'Post review'}
                </button>
              </form>
            )}
            {data.reviews.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No reviews yet.{user && !progress ? ' Open the book to leave the first one.' : ''}</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {data.reviews.map((r) => (
                  <li key={r.id} className="rounded-2xl bg-slate-50 px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-800">{r.mine ? 'You' : r.reviewer}</span>
                      <Stars value={r.rating} />
                    </div>
                    {r.body && <p className="mt-1 text-sm text-slate-700">{r.body}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <BookRail title="More like this" books={data.related} to={book.category_slug ? `/library/category/${book.category_slug}` : undefined} />
    </div>
  );
};

export default BookDetails;
