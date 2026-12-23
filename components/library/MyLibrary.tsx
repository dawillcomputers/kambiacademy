import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { BookGrid, EmptyState, Notice, SkeletonGrid } from './shared';
import { LibraryBook } from './types';

interface Shelf { id: number; name: string; books: LibraryBook[] }
interface Mine { reading: LibraryBook[]; finished: LibraryBook[]; purchased: LibraryBook[]; saved: LibraryBook[]; shelves: Shelf[] }

type Tab = 'reading' | 'purchased' | 'saved' | 'shelves' | 'finished';

const MyLibrary: React.FC = () => {
  const [data, setData] = useState<Mine | null>(null);
  const [tab, setTab] = useState<Tab>('reading');
  const [error, setError] = useState('');
  const [shelfName, setShelfName] = useState('');
  const [openShelf, setOpenShelf] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.myLibrary());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your library.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const action = async (body: Record<string, any>) => {
    try { await api.libraryAction(body); await load(); } catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.'); }
  };

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'reading', label: 'Reading now', count: data?.reading.length || 0 },
    { key: 'purchased', label: 'Purchased', count: data?.purchased.length || 0 },
    { key: 'saved', label: 'Saved', count: data?.saved.length || 0 },
    { key: 'shelves', label: 'My shelves', count: data?.shelves.length || 0 },
    { key: 'finished', label: 'Finished', count: data?.finished.length || 0 },
  ];

  const browse = <Link to="/library/browse" className="rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white">Browse books</Link>;
  const shelf = data?.shelves.find((s) => s.id === openShelf);

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-slate-900 sm:text-3xl">My Library</h1>
      {data && (
        <div className="mt-4 grid grid-cols-3 gap-3 sm:max-w-lg">
          {[['Reading', data.reading.length], ['Finished', data.finished.length], ['Owned', data.purchased.length]].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-gradient-to-br from-indigo-50 to-white px-4 py-3 ring-1 ring-indigo-100">
              <p className="font-display text-2xl font-bold text-indigo-700">{v}</p>
              <p className="text-xs font-semibold text-slate-500">{k}</p>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6 flex gap-1 overflow-x-auto border-b border-slate-200">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => { setTab(t.key); setOpenShelf(null); }} className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold transition ${tab === t.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {t.label} <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-[11px] text-slate-600">{t.count}</span>
          </button>
        ))}
      </div>

      <div className="mt-6">
        {error && <Notice kind="error">{error}</Notice>}
        {!data ? (
          <SkeletonGrid />
        ) : tab === 'reading' ? (
          data.reading.length ? <BookGrid books={data.reading} showProgress /> : <EmptyState title="You're not reading anything yet" body="Start a free book and your place is saved here." action={browse} />
        ) : tab === 'purchased' ? (
          data.purchased.length ? <BookGrid books={data.purchased} /> : <EmptyState title="No purchased books yet" body="Books you buy stay here for good." action={browse} />
        ) : tab === 'saved' ? (
          data.saved.length ? <BookGrid books={data.saved} /> : <EmptyState title="Nothing saved yet" body="Tap Save for later on any book to keep it here." action={browse} />
        ) : tab === 'finished' ? (
          data.finished.length ? <BookGrid books={data.finished} showProgress /> : <EmptyState title="No finished books yet" body="Mark a book as finished in the reader to see it here." />
        ) : shelf ? (
          <div>
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <button onClick={() => setOpenShelf(null)} className="text-sm font-semibold text-indigo-600">← All shelves</button>
              <h2 className="font-display text-xl font-bold text-slate-900">{shelf.name}</h2>
              <button
                onClick={() => { if (window.confirm(`Delete the shelf "${shelf.name}"? The books stay in the library.`)) { setOpenShelf(null); void action({ action: 'shelf_delete', shelfId: shelf.id }); } }}
                className="ml-auto text-xs font-semibold text-slate-400 hover:text-rose-600"
              >
                Delete shelf
              </button>
            </div>
            {shelf.books.length ? <BookGrid books={shelf.books} /> : <EmptyState title="This shelf is empty" body="Open any book and use Add to shelf." action={browse} />}
          </div>
        ) : (
          <div>
            <form onSubmit={(e) => { e.preventDefault(); if (shelfName.trim()) { void action({ action: 'shelf_create', name: shelfName }); setShelfName(''); } }} className="mb-6 flex max-w-md gap-2">
              <input value={shelfName} onChange={(e) => setShelfName(e.target.value)} maxLength={60} placeholder="New shelf, e.g. Exam prep" className="min-w-0 flex-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-900" />
              <button className="rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white">Create shelf</button>
            </form>
            {data.shelves.length === 0 ? (
              <EmptyState title="No shelves yet" body="Group books your way, for a course, a topic or a reading goal." />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.shelves.map((s) => (
                  <button key={s.id} onClick={() => setOpenShelf(s.id)} className="group rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                    <div className="flex h-24 items-end gap-1.5 overflow-hidden">
                      {s.books.slice(0, 5).map((b) => (
                        <div key={b.id} className="h-full w-12 shrink-0 overflow-hidden rounded-md bg-gradient-to-br from-indigo-200 to-violet-300 bg-cover bg-center shadow" style={b.cover_url ? { backgroundImage: `url(${b.cover_url})` } : undefined} />
                      ))}
                      {s.books.length === 0 && <div className="flex h-full w-full items-center justify-center rounded-lg bg-slate-50 text-xs text-slate-400">Empty shelf</div>}
                    </div>
                    <p className="mt-3 font-semibold text-slate-900 group-hover:text-indigo-700">{s.name}</p>
                    <p className="text-xs text-slate-500">{s.books.length} {s.books.length === 1 ? 'book' : 'books'}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MyLibrary;
