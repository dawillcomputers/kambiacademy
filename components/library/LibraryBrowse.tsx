import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { BookGrid, EmptyState, Notice, SkeletonGrid } from './shared';
import { LibraryBook, LibraryCategory } from './types';

const sorts = [
  { value: 'newest', label: 'Newest' },
  { value: 'popular', label: 'Most read' },
  { value: 'rating', label: 'Top rated' },
  { value: 'title', label: 'Title A to Z' },
  { value: 'price_low', label: 'Price: low to high' },
  { value: 'price_high', label: 'Price: high to low' },
];

const LibraryBrowse: React.FC = () => {
  const { user } = useAuth();
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const [categories, setCategories] = useState<LibraryCategory[]>([]);
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const q = params.get('q') || '';
  const price = params.get('price') || '';
  const sort = params.get('sort') || 'newest';
  const category = slug || params.get('category') || '';
  const filterKey = `${q}|${price}|${sort}|${category}|${user?.id || ''}`;

  useEffect(() => {
    api.libraryCategories().then((r) => setCategories(r.categories || [])).catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPage(1);
    api
      .browseBooks({ q, price, sort, category, page: 1 })
      .then((r) => { if (!cancelled) { setBooks(r.books || []); setHasMore(!!r.hasMore); setError(''); } })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load books.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  const loadMore = async () => {
    const next = page + 1;
    setLoading(true);
    try {
      const r = await api.browseBooks({ q, price, sort, category, page: next });
      setBooks((prev) => [...prev, ...(r.books || [])]);
      setHasMore(!!r.hasMore);
      setPage(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more books.');
    } finally {
      setLoading(false);
    }
  };

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  const current = useMemo(() => categories.find((c) => c.slug === category), [categories, category]);
  const heading = q ? `Results for “${q}”` : current ? current.name : price === 'free' ? 'Free books' : 'All books';
  const chip = (active: boolean) => `whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${active ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300'}`;

  return (
    <div>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold text-slate-900 sm:text-3xl">{heading}</h1>
        {current && <p className="text-sm text-slate-500">{current.book_count} {current.book_count === 1 ? 'book' : 'books'} in this category</p>}
      </div>

      <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
        <Link to={`/library/browse${q ? `?q=${encodeURIComponent(q)}` : ''}`} className={chip(!category)}>All</Link>
        {categories.filter((c) => c.book_count > 0 || c.slug === category).map((c) => (
          <Link key={c.id} to={`/library/category/${c.slug}`} className={chip(c.slug === category)}>
            {c.icon} {c.name}
          </Link>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-full bg-slate-100 p-1">
          {[['', 'Any price'], ['free', 'Free'], ['paid', 'Paid']].map(([v, label]) => (
            <button key={v} onClick={() => setParam('price', v)} className={`rounded-full px-3 py-1 text-xs font-semibold ${price === v ? 'bg-white text-slate-900 shadow' : 'text-slate-600'}`}>{label}</button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-xs text-slate-600">
          Sort by
          <select value={sort} onChange={(e) => setParam('sort', e.target.value)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800">
            {sorts.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
      </div>

      <div className="mt-6">
        {error && <Notice kind="error">{error}</Notice>}
        {loading && books.length === 0 ? (
          <SkeletonGrid count={12} />
        ) : books.length === 0 ? (
          <EmptyState
            title={q ? 'No books match your search' : 'No books here yet'}
            body={q ? 'Try a shorter word, an author’s name or another category.' : 'New books are added regularly.'}
            action={<Link to="/library/browse" className="rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white">See all books</Link>}
          />
        ) : (
          <>
            <BookGrid books={books} />
            {hasMore && (
              <div className="mt-10 text-center">
                <button onClick={loadMore} disabled={loading} className="rounded-full border border-slate-300 bg-white px-6 py-2.5 text-sm font-semibold text-slate-800 hover:border-indigo-400 disabled:opacity-60">
                  {loading ? 'Loading…' : 'Load more'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default LibraryBrowse;
