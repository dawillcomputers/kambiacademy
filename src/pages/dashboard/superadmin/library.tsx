import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../../lib/api';

interface Category { id: number; slug: string; name: string; icon: string | null; book_count: number }

interface AdminBook {
  id: number;
  title: string;
  subtitle: string;
  author: string;
  description: string;
  category: string;
  category_id: number | null;
  price: number;
  access_type: 'read' | 'download';
  format: 'pdf' | 'epub' | 'file';
  cover_url: string | null;
  published: number;
  featured: boolean;
  pages: number | null;
  language: string;
  level: string;
  publisher: string;
  published_year: number | null;
  isbn: string;
  tags: string;
  read_count: number;
  rating_avg: number;
  rating_count: number;
  file_size: number;
}

const emptyForm = {
  title: '', subtitle: '', author: '', description: '', category_id: '', price: '0', access_type: 'read' as 'read' | 'download',
  language: 'English', pages: '', level: '', publisher: '', published_year: '', isbn: '', tags: '', featured: false, published: true,
};
type Form = typeof emptyForm;

const toForm = (b: AdminBook): Form => ({
  title: b.title, subtitle: b.subtitle, author: b.author, description: b.description, category_id: b.category_id ? String(b.category_id) : '',
  price: String(b.price), access_type: b.access_type, language: b.language || 'English', pages: b.pages ? String(b.pages) : '', level: b.level,
  publisher: b.publisher, published_year: b.published_year ? String(b.published_year) : '', isbn: b.isbn, tags: b.tags, featured: b.featured, published: !!b.published,
});

const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export default function SuperAdminLibraryPage() {
  const [books, setBooks] = useState<AdminBook[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<Form>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [filter, setFilter] = useState('');
  const [newCategory, setNewCategory] = useState({ name: '', icon: '' });
  const fileRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listAdminBooks();
      setBooks(res.books || []);
      setCategories(res.categories || []);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load books.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    if (fileRef.current) fileRef.current.value = '';
    if (coverRef.current) coverRef.current.value = '';
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) { setError('Title is required.'); return; }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      if (editingId) {
        await api.updateBook({
          id: editingId, title: form.title, subtitle: form.subtitle, author: form.author, description: form.description,
          category_id: form.category_id ? Number(form.category_id) : null, price: Number(form.price) || 0, access_type: form.access_type,
          language: form.language, pages: form.pages, level: form.level, publisher: form.publisher, published_year: form.published_year,
          isbn: form.isbn, tags: form.tags, featured: form.featured, published: form.published,
        } as any);
        setNotice('Book updated.');
      } else {
        const file = fileRef.current?.files?.[0];
        if (!file) { setError('Choose a book file (PDF or EPUB).'); setSaving(false); return; }
        const fd = new FormData();
        Object.entries(form).forEach(([k, v]) => {
          if (typeof v === 'boolean') fd.set(k, v ? '1' : '0');
          else fd.set(k, v);
        });
        fd.set('price', form.price || '0');
        fd.set('file', file);
        const cover = coverRef.current?.files?.[0];
        if (cover) fd.set('cover', cover);
        await api.createBook(fd);
        setNotice('Book added to the library.');
      }
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save the book.');
    } finally {
      setSaving(false);
    }
  };

  const patch = async (id: number, changes: Record<string, any>) => {
    setBusyId(id);
    setError('');
    try {
      await api.updateBook({ id, ...changes } as any);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update book.');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (book: AdminBook) => {
    if (!window.confirm(`Delete "${book.title}"? This removes the file, and readers who bought it lose access.`)) return;
    setBusyId(book.id);
    setError('');
    try {
      await api.deleteBook(book.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete book.');
    } finally {
      setBusyId(null);
    }
  };

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategory.name.trim()) return;
    try {
      await api.createLibraryCategory(newCategory);
      setNewCategory({ name: '', icon: '' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add the category.');
    }
  };

  const removeCategory = async (c: Category) => {
    if (!window.confirm(`Delete the category "${c.name}"? Its ${c.book_count} books stay, without a category.`)) return;
    try { await api.deleteLibraryCategory(c.id); await load(); } catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete the category.'); }
  };

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? books.filter((b) => `${b.title} ${b.author} ${b.category}`.toLowerCase().includes(f)) : books;
  }, [books, filter]);

  const stats = useMemo(() => ({
    total: books.length,
    published: books.filter((b) => b.published).length,
    free: books.filter((b) => b.price <= 0).length,
    reads: books.reduce((n, b) => n + (b.read_count || 0), 0),
  }), [books]);

  // Arbitrary hex values bypass the .dash-root theme remap, so the field stays a
  // white box with black text in both light and dark dashboard themes.
  const input = 'w-full rounded-xl border border-slate-300 bg-[#ffffff] px-4 py-2.5 text-sm text-[#000000] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500';
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <section className="rounded-[32px] border border-white/10 bg-[radial-gradient(circle_at_top_left,rgba(99,102,241,0.24),transparent_28%),linear-gradient(135deg,#111b2e,#0b1220_60%,#111827)] px-6 py-8 shadow-2xl shadow-black/30">
        <p className="text-xs font-semibold uppercase tracking-[0.32em] text-[#A9B4CC]">E-library</p>
        <h1 className="mt-3 text-4xl font-bold text-[#EAF0FF]">Books & reading materials</h1>
        <p className="mt-3 max-w-3xl text-sm leading-7 text-[#A9B4CC]">
          Upload PDF or EPUB books, sort them into categories and feature the best ones on the library home page. Prices are set in USD (0 means free) and charged in Naira at checkout. PDF books can be read in the browser; EPUB books are downloaded.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[['Books', stats.total], ['Published', stats.published], ['Free', stats.free], ['Reads', stats.reads]].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-white/5 px-4 py-3">
              <p className="text-2xl font-bold text-[#EAF0FF]">{v}</p>
              <p className="text-xs text-[#A9B4CC]">{k}</p>
            </div>
          ))}
        </div>
      </section>

      {notice && <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-100">{notice}</div>}
      {error && <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-200">{error}</div>}

      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">{editingId ? 'Edit book details' : 'Add a book'}</h2>
            {editingId && <button type="button" onClick={resetForm} className="text-sm font-semibold text-slate-500 hover:text-slate-800">Cancel editing</button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input className={input} placeholder="Title *" value={form.title} onChange={set('title')} />
            <input className={input} placeholder="Subtitle" value={form.subtitle} onChange={set('subtitle')} />
            <input className={input} placeholder="Author" value={form.author} onChange={set('author')} />
            <select className={input} value={form.category_id} onChange={set('category_id')}>
              <option value="">No category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
          </div>
          <textarea className={input} rows={3} placeholder="Description" value={form.description} onChange={set('description')} />
          <div className="grid gap-3 sm:grid-cols-3">
            <input className={input} type="number" min={0} step="0.01" placeholder="Price (USD, 0 = free)" value={form.price} onChange={set('price')} />
            <select className={input} value={form.access_type} onChange={(e) => setForm({ ...form, access_type: e.target.value as 'read' | 'download' })}>
              <option value="read">Read online</option>
              <option value="download">Download</option>
            </select>
            <input className={input} type="number" min={1} placeholder="Pages" value={form.pages} onChange={set('pages')} />
            <input className={input} placeholder="Language" value={form.language} onChange={set('language')} />
            <select className={input} value={form.level} onChange={set('level')}>
              <option value="">Any level</option>
              <option>Beginner</option>
              <option>Intermediate</option>
              <option>Advanced</option>
            </select>
            <input className={input} type="number" min={1000} max={2100} placeholder="Year published" value={form.published_year} onChange={set('published_year')} />
            <input className={input} placeholder="Publisher" value={form.publisher} onChange={set('publisher')} />
            <input className={input} placeholder="ISBN" value={form.isbn} onChange={set('isbn')} />
            <input className={input} placeholder="Tags, comma separated" value={form.tags} onChange={set('tags')} />
          </div>
          {!editingId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-slate-700">
                Book file (PDF or EPUB) *
                <input ref={fileRef} type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" className="mt-1 block w-full text-sm text-slate-700" />
              </label>
              <label className="text-sm text-slate-700">
                Cover image (optional)
                <input ref={coverRef} type="file" accept="image/*" className="mt-1 block w-full text-sm text-slate-700" />
              </label>
            </div>
          )}
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} />
              Published (visible in the library)
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} />
              Featured on the library home page
            </label>
          </div>
          <button type="submit" disabled={saving} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
            {saving ? (editingId ? 'Saving…' : 'Uploading…') : editingId ? 'Save changes' : 'Add book'}
          </button>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Categories</h2>
          <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                <span>{c.icon} {c.name} <span className="text-xs text-slate-400">({c.book_count})</span></span>
                <button onClick={() => removeCategory(c)} className="text-xs text-slate-400 hover:text-rose-600">Delete</button>
              </li>
            ))}
          </ul>
          <form onSubmit={addCategory} className="mt-3 flex gap-2">
            <input className={`${input} w-16 px-2 text-center`} placeholder="🙂" value={newCategory.icon} onChange={(e) => setNewCategory({ ...newCategory, icon: e.target.value })} />
            <input className={input} placeholder="New category" value={newCategory.name} onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })} />
            <button className="rounded-xl bg-slate-900 px-3 text-sm font-semibold text-white">Add</button>
          </form>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900">All books ({books.length})</h2>
          <input className={`${input} max-w-xs`} placeholder="Filter by title, author or category" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        {loading ? (
          <p className="mt-3 text-sm text-slate-500">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">No books yet.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {shown.map((book) => (
              <div key={book.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="h-14 w-10 shrink-0 rounded bg-slate-100 bg-cover bg-center" style={book.cover_url ? { backgroundImage: `url(${book.cover_url})` } : undefined} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">{book.featured && '★ '}{book.title}</p>
                    <p className="truncate text-xs text-slate-500">
                      {book.author || 'Unknown author'} · {book.category || 'No category'} · {Number(book.price) > 0 ? `$${Number(book.price).toFixed(2)}` : 'Free'} · {book.format.toUpperCase()} {book.file_size ? mb(book.file_size) : ''} · {book.published ? 'Published' : 'Hidden'}
                    </p>
                    <p className="text-xs text-slate-400">{book.read_count} reads{book.rating_count ? ` · ${book.rating_avg}★ from ${book.rating_count}` : ''}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button onClick={() => { setEditingId(book.id); setForm(toForm(book)); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200">Edit</button>
                  <button onClick={() => patch(book.id, { featured: !book.featured })} disabled={busyId === book.id} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-60">
                    {book.featured ? 'Unfeature' : 'Feature'}
                  </button>
                  <button onClick={() => patch(book.id, { published: book.published ? 0 : 1 })} disabled={busyId === book.id} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-60">
                    {book.published ? 'Unpublish' : 'Publish'}
                  </button>
                  <button onClick={() => remove(book)} disabled={busyId === book.id} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-rose-100 hover:text-rose-700 disabled:opacity-60">
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
