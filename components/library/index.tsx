import React, { FormEvent, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import LibraryHome from './LibraryHome';
import LibraryBrowse from './LibraryBrowse';
import BookDetails from './BookDetails';
import BookReader from './BookReader';
import MyLibrary from './MyLibrary';
import { Notice } from './shared';

// Search box shared by every library screen.
const SearchBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [q, setQ] = useState(() => new URLSearchParams(location.search).get('q') || '');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/library/browse${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  };
  return (
    <form onSubmit={submit} role="search" className="relative w-full md:max-w-md">
      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">🔍</span>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search titles, authors, topics"
        aria-label="Search the library"
        className="w-full rounded-full border border-slate-200 bg-white py-2.5 pl-11 pr-4 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-200"
      />
    </form>
  );
};

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition ${isActive ? 'bg-indigo-600 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`;

const LibraryShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  // Flutterwave sends buyers back to /library?book_tx=...&book_id=...
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const bookTx = params.get('book_tx');
    if (!bookTx) return;
    const bookId = Number(params.get('book_id')) || 0;
    void (async () => {
      try {
        const res = await api.verifyBookPurchase({
          transaction_ref: bookTx,
          flutterwaveTransactionId: params.get('transaction_id') || undefined,
          status: params.get('status') || undefined,
        });
        const ok = res.status === 'success';
        setNotice({ kind: ok ? 'success' : 'error', text: res.message || (ok ? 'Purchase confirmed. The book is in your library.' : 'Payment was not completed.') });
        navigate(ok && bookId ? `/library/book/${bookId}` : '/library', { replace: true });
      } catch (err) {
        setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not confirm the purchase.' });
        navigate('/library', { replace: true });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <nav className="flex gap-1 overflow-x-auto" aria-label="Library">
          <NavLink end to="/library" className={tabClass}>Home</NavLink>
          <NavLink to="/library/browse" className={tabClass}>Browse</NavLink>
          {user && <NavLink to="/library/me" className={tabClass}>My Library</NavLink>}
        </nav>
        <SearchBar key={location.pathname} />
      </div>
      {notice && <Notice kind={notice.kind}>{notice.text}</Notice>}
      {children}
    </div>
  );
};

const RequireReader: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return children;
};

const LibraryRoutes: React.FC = () => (
  <Routes>
    <Route path="read/:id" element={<RequireReader><BookReader /></RequireReader>} />
    <Route path="*" element={
      <LibraryShell>
        <Routes>
          <Route index element={<LibraryHome />} />
          <Route path="browse" element={<LibraryBrowse />} />
          <Route path="category/:slug" element={<LibraryBrowse />} />
          <Route path="book/:id" element={<BookDetails />} />
          <Route path="me" element={<RequireReader><MyLibrary /></RequireReader>} />
          <Route path="*" element={<Navigate to="/library" replace />} />
        </Routes>
      </LibraryShell>
    } />
  </Routes>
);

export default LibraryRoutes;
