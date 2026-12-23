import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { Bookmark } from './types';
import { downloadBook } from './BookDetails';

// Best-effort page count read from the PDF itself, so progress works even
// when the admin didn't enter the page count.
const countPdfPages = async (blobUrl: string): Promise<number | null> => {
  try {
    const text = await (await fetch(blobUrl)).text();
    let max = 0;
    for (const m of text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)/g)) max = Math.max(max, Number(m[1]));
    for (const m of text.matchAll(/\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)) max = Math.max(max, Number(m[1]));
    if (!max) max = (text.match(/\/Type\s*\/Page(?!s)\b/g) || []).length;
    return max > 0 && max < 100000 ? max : null;
  } catch {
    return null;
  }
};

const BookReader: React.FC = () => {
  const { id } = useParams();
  const bookId = Number(id);
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<'pdf' | 'epub' | 'file'>('pdf');
  const [url, setUrl] = useState('');
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [total, setTotal] = useState<number | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [panel, setPanel] = useState(false);
  const [note, setNote] = useState('');
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved'>('idle');
  const ready = useRef(false);

  useEffect(() => {
    let blob = '';
    let cancelled = false;
    void (async () => {
      try {
        const details = await api.bookDetails(bookId);
        if (cancelled) return;
        const book = details.book;
        setTitle(book.title);
        setFormat(book.format);
        if (!book.owned) { navigate(`/library/book/${bookId}`, { replace: true }); return; }
        const opened = await api.libraryAction({ action: 'open', bookId });
        const fromLink = Number(search.get('page')) || 0;
        const startPage = fromLink || opened.progress?.current_page || 1;
        setPage(startPage);
        setPageInput(String(startPage));
        setFinished(!!opened.progress?.finished_at);
        setBookmarks(details.me?.bookmarks || []);
        blob = await api.fetchBookBlobUrl(bookId);
        if (cancelled) { URL.revokeObjectURL(blob); return; }
        setUrl(blob);
        const known = book.pages || opened.progress?.total_pages || null;
        const counted = book.format === 'pdf' && !known ? await countPdfPages(blob) : null;
        setTotal(known || counted);
        ready.current = true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not open this book.');
      }
    })();
    return () => { cancelled = true; if (blob) URL.revokeObjectURL(blob); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  // Save the reader's place a moment after they stop turning pages.
  useEffect(() => {
    if (!ready.current) return;
    setSaved('saving');
    const t = window.setTimeout(() => {
      api.libraryAction({ action: 'progress', bookId, page, totalPages: total || undefined })
        .then(() => setSaved('saved'))
        .catch(() => setSaved('idle'));
    }, 1200);
    return () => window.clearTimeout(t);
  }, [page, total, bookId]);

  const goTo = (p: number) => {
    const next = Math.max(1, total ? Math.min(total, p) : p);
    setPage(next);
    setPageInput(String(next));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') goTo(page + 1);
      if (e.key === 'ArrowLeft') goTo(page - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const addBookmark = async () => {
    try {
      const res = await api.libraryAction({ action: 'bookmark', bookId, page, note });
      setBookmarks((b) => [...b, { id: res.id, page: res.page, note: res.note, created_at: new Date().toISOString() }].sort((a, c) => a.page - c.page));
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the bookmark.');
    }
  };

  const removeBookmark = async (bm: Bookmark) => {
    setBookmarks((b) => b.filter((x) => x.id !== bm.id));
    await api.libraryAction({ action: 'unbookmark', bookmarkId: bm.id }).catch(() => undefined);
  };

  const toggleFinished = async () => {
    const next = !finished;
    setFinished(next);
    await api.libraryAction({ action: 'finish', bookId, finished: next }).catch(() => setFinished(!next));
  };

  const percent = total ? Math.round((page / total) * 100) : 0;
  const marked = bookmarks.some((b) => b.page === page);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-white">
      <header className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 sm:gap-3 sm:px-4">
        <Link to={`/library/book/${bookId}`} className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20">← Back</Link>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold sm:text-base">{title || 'Opening…'}</p>
        {format === 'pdf' && url && (
          <div className="flex items-center gap-1 text-sm">
            <button onClick={() => goTo(page - 1)} aria-label="Previous page" className="rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/20">‹</button>
            <form onSubmit={(e) => { e.preventDefault(); goTo(Number(pageInput) || 1); }} className="flex items-center gap-1">
              <input value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))} aria-label="Page number" className="w-12 rounded-md bg-white/10 px-2 py-1 text-center text-white" />
              {total && <span className="text-white/60">/ {total}</span>}
            </form>
            <button onClick={() => goTo(page + 1)} aria-label="Next page" className="rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/20">›</button>
          </div>
        )}
        <button onClick={() => setPanel((p) => !p)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${marked ? 'bg-amber-400 text-slate-900' : 'bg-white/10 hover:bg-white/20'}`}>
          🔖 {bookmarks.length || ''}
        </button>
      </header>

      {total ? (
        <div className="h-1 w-full bg-white/10"><div className="h-full bg-indigo-400 transition-all" style={{ width: `${percent}%` }} /></div>
      ) : null}

      <div className="relative flex flex-1 overflow-hidden">
        <main className="flex-1 bg-slate-800">
          {error ? (
            <div className="flex h-full items-center justify-center p-8 text-center text-rose-200">{error}</div>
          ) : !url ? (
            <div className="flex h-full items-center justify-center text-white/60">Opening your book…</div>
          ) : format === 'pdf' ? (
            <iframe title={title} src={`${url}#page=${page}`} className="h-full w-full bg-white" />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
              <p className="text-white/80">This book is an EPUB. Download it to read in any e-book app.</p>
              <button onClick={() => downloadBook({ id: bookId, title, format })} className="rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold">Download</button>
            </div>
          )}
        </main>

        {panel && (
          <aside className="absolute inset-y-0 right-0 z-10 flex w-full max-w-xs flex-col border-l border-white/10 bg-slate-900 p-4 shadow-2xl sm:static">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Bookmarks</h2>
              <button onClick={() => setPanel(false)} className="text-sm text-white/60 hover:text-white">Close</button>
            </div>
            <div className="mt-3 rounded-xl bg-white/5 p-3">
              <p className="text-xs text-white/60">Bookmark page {page}</p>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Add a note (optional)" className="mt-2 w-full rounded-lg bg-white/10 px-3 py-2 text-sm text-white placeholder:text-white/40" />
              <button onClick={addBookmark} className="mt-2 w-full rounded-lg bg-indigo-500 py-2 text-sm font-semibold hover:bg-indigo-400">Add bookmark</button>
            </div>
            <ul className="mt-4 flex-1 space-y-2 overflow-y-auto">
              {bookmarks.length === 0 && <li className="text-sm text-white/50">No bookmarks yet.</li>}
              {bookmarks.map((b) => (
                <li key={b.id} className="flex items-start justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm">
                  <button onClick={() => goTo(b.page)} className="min-w-0 text-left">
                    <span className="font-semibold">Page {b.page}</span>
                    {b.note && <span className="block truncate text-xs text-white/60">{b.note}</span>}
                  </button>
                  <button onClick={() => removeBookmark(b)} aria-label="Remove bookmark" className="text-white/40 hover:text-rose-300">✕</button>
                </li>
              ))}
            </ul>
            <button onClick={toggleFinished} className={`mt-4 rounded-lg py-2 text-sm font-semibold ${finished ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/10 hover:bg-white/20'}`}>
              {finished ? '✓ Marked as finished' : 'Mark as finished'}
            </button>
          </aside>
        )}
      </div>

      <footer className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-1.5 text-[11px] text-white/50">
        <span>{total ? `${percent}% read` : `Page ${page}`}</span>
        {url && format === 'pdf' && <a href={`${url}#page=${page}`} target="_blank" rel="noreferrer" className="hover:text-white">Open in a new tab</a>}
        <span>{saved === 'saving' ? 'Saving your place…' : saved === 'saved' ? 'Place saved' : ''}</span>
      </footer>
    </div>
  );
};

export default BookReader;
