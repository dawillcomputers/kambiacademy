import { getAuthUser, isFullAdmin } from '../_shared/auth';
import { LIST_COLS, clampInt, escapeLike, idSet, ownedIdsStatement, shortName, toBook } from '../_shared/library';

interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
}

const MAX_FILE_BYTES = 80 * 1024 * 1024; // 80MB per book
const MAX_COVER_BYTES = 6 * 1024 * 1024;
const PAGE_SIZE = 24;

const safeExt = (name: string, fallback: string) =>
  (name.split('.').pop() || fallback).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || fallback;

const SORTS: Record<string, string> = {
  newest: 'b.created_at DESC',
  popular: 'b.read_count DESC, b.created_at DESC',
  rating: 'b.rating_avg DESC, b.rating_count DESC',
  title: 'b.title COLLATE NOCASE ASC',
  price_low: 'b.price ASC, b.created_at DESC',
  price_high: 'b.price DESC, b.created_at DESC',
};

const CATEGORY_SQL =
  'SELECT c.id, c.slug, c.name, c.icon, (SELECT COUNT(*) FROM books x WHERE x.published = 1 AND x.category_id = c.id) AS book_count FROM library_categories c ORDER BY c.sort_order, c.name';

// GET /api/books?home=1          -> home page rails + categories (one batch)
// GET /api/books?browse=1&q=&category=&price=&sort=&page=  -> search / browse, paged
// GET /api/books?id=123          -> book details, reviews, related, and the reader's own state
// GET /api/books?mine=1          -> the signed-in reader's library (reading, bought, saved, shelves, finished)
// GET /api/books?admin=1         -> full list for admins (incl. unpublished)
// GET /api/books                 -> newest published books (kept for older clients)
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const params = url.searchParams;
  const user = await getAuthUser(request, env.DB);
  const db = env.DB;

  if (params.get('admin') === '1') {
    if (!user || !isFullAdmin(user)) return Response.json({ error: 'Unauthorized' }, { status: 403 });
    const [books, cats] = await db.batch([
      db.prepare(`SELECT ${LIST_COLS}, b.file_name, b.file_size, b.publisher, b.published_year, b.isbn, b.tags FROM books b ORDER BY b.created_at DESC LIMIT 500`),
      db.prepare(CATEGORY_SQL),
    ]);
    return Response.json({
      books: (books.results || []).map((b: any) => ({ ...toBook(b, true), file_name: b.file_name, file_size: b.file_size, publisher: b.publisher || '', published_year: b.published_year ?? null, isbn: b.isbn || '', tags: b.tags || '' })),
      categories: cats.results || [],
    });
  }

  if (params.get('home') === '1') {
    const pub = `SELECT ${LIST_COLS} FROM books b WHERE b.published = 1`;
    const stmts = [
      db.prepare(`${pub} AND b.featured = 1 ORDER BY b.created_at DESC LIMIT 8`),
      db.prepare(`${pub} ORDER BY b.created_at DESC LIMIT 12`),
      db.prepare(`${pub} AND b.read_count > 0 ORDER BY b.read_count DESC LIMIT 12`),
      db.prepare(`${pub} AND b.price <= 0 ORDER BY b.created_at DESC LIMIT 12`),
      db.prepare(CATEGORY_SQL),
      db.prepare('SELECT COUNT(*) AS n FROM books WHERE published = 1'),
    ];
    if (user) {
      stmts.push(
        db.prepare(
          `SELECT ${LIST_COLS}, p.current_page, p.total_pages, p.percent, p.last_read_at FROM book_reading_progress p JOIN books b ON b.id = p.book_id
           WHERE p.user_id = ? AND p.finished_at IS NULL AND b.published = 1 ORDER BY p.last_read_at DESC LIMIT 6`,
        ).bind(user.id),
        ownedIdsStatement(db, user.id),
      );
    }
    const res = await db.batch(stmts);
    const owned = user ? idSet(res[7].results) : new Set<number>();
    const map = (rows: any[] | undefined) => (rows || []).map((b) => toBook(b, owned.has(b.id)));
    return Response.json({
      featured: map(res[0].results),
      newest: map(res[1].results),
      popular: map(res[2].results),
      free: map(res[3].results),
      categories: res[4].results || [],
      total: Number((res[5].results?.[0] as any)?.n) || 0,
      continueReading: user
        ? (res[6].results || []).map((b: any) => ({ ...toBook(b, owned.has(b.id)), progress: { current_page: b.current_page, total_pages: b.total_pages, percent: b.percent, last_read_at: b.last_read_at } }))
        : [],
    });
  }

  const idParam = params.get('id');
  if (idParam) {
    const id = Number(idParam);
    const admin = !!user && isFullAdmin(user);
    const stmts = [
      db.prepare(`SELECT ${LIST_COLS}, b.publisher, b.published_year, b.isbn, b.tags, c.name AS category_name, c.slug AS category_slug FROM books b LEFT JOIN library_categories c ON c.id = b.category_id WHERE b.id = ?${admin ? '' : ' AND b.published = 1'}`).bind(id),
      db.prepare('SELECT r.id, r.rating, r.body, r.created_at, r.user_id, u.name FROM book_reviews r JOIN users u ON u.id = r.user_id WHERE r.book_id = ? ORDER BY r.created_at DESC LIMIT 10').bind(id),
      db.prepare(`SELECT ${LIST_COLS} FROM books b WHERE b.published = 1 AND b.category_id = (SELECT category_id FROM books WHERE id = ?) AND b.id <> ? ORDER BY b.created_at DESC LIMIT 6`).bind(id, id),
    ];
    if (user) {
      stmts.push(
        db.prepare("SELECT 1 AS ok FROM book_purchases WHERE user_id = ? AND book_id = ? AND status = 'success' LIMIT 1").bind(user.id, id),
        db.prepare('SELECT current_page, total_pages, percent, last_read_at, finished_at FROM book_reading_progress WHERE user_id = ? AND book_id = ?').bind(user.id, id),
        db.prepare('SELECT id, page, note, created_at FROM book_bookmarks WHERE user_id = ? AND book_id = ? ORDER BY page LIMIT 200').bind(user.id, id),
        db.prepare('SELECT 1 AS ok FROM book_saved WHERE user_id = ? AND book_id = ?').bind(user.id, id),
        db.prepare('SELECT s.id, s.name, EXISTS (SELECT 1 FROM book_shelf_items i WHERE i.shelf_id = s.id AND i.book_id = ?) AS has_book FROM book_shelves s WHERE s.user_id = ? ORDER BY s.created_at LIMIT 50').bind(id, user.id),
      );
    }
    const res = await db.batch(stmts);
    const row: any = res[0].results?.[0];
    if (!row) return Response.json({ error: 'Book not found' }, { status: 404 });
    const owned = admin || !!res[3]?.results?.length;
    return Response.json({
      book: {
        ...toBook(row, owned),
        publisher: row.publisher || '',
        published_year: row.published_year ?? null,
        isbn: row.isbn || '',
        tags: (row.tags || '').split(',').map((t: string) => t.trim()).filter(Boolean),
        category_name: row.category_name || row.category || '',
        category_slug: row.category_slug || '',
      },
      reviews: (res[1].results || []).map((r: any) => ({ id: r.id, rating: r.rating, body: r.body || '', created_at: r.created_at, reviewer: shortName(r.name), mine: !!user && r.user_id === user.id })),
      related: (res[2].results || []).map((b: any) => toBook(b, false)),
      me: user
        ? {
            progress: res[4].results?.[0] || null,
            bookmarks: res[5].results || [],
            saved: !!res[6].results?.length,
            shelves: (res[7].results || []).map((s: any) => ({ id: s.id, name: s.name, has_book: !!s.has_book })),
          }
        : null,
    });
  }

  if (params.get('mine') === '1') {
    if (!user) return Response.json({ error: 'Not authenticated' }, { status: 401 });
    const res = await db.batch([
      db.prepare(`SELECT ${LIST_COLS}, p.current_page, p.total_pages, p.percent, p.last_read_at, p.finished_at FROM book_reading_progress p JOIN books b ON b.id = p.book_id WHERE p.user_id = ? ORDER BY p.last_read_at DESC LIMIT 100`).bind(user.id),
      db.prepare(`SELECT ${LIST_COLS}, MAX(bp.paid_at) AS paid_at FROM book_purchases bp JOIN books b ON b.id = bp.book_id WHERE bp.user_id = ? AND bp.status = 'success' GROUP BY b.id ORDER BY paid_at DESC LIMIT 200`).bind(user.id),
      db.prepare(`SELECT ${LIST_COLS}, s.created_at AS saved_at FROM book_saved s JOIN books b ON b.id = s.book_id WHERE s.user_id = ? AND b.published = 1 ORDER BY s.created_at DESC LIMIT 200`).bind(user.id),
      db.prepare('SELECT id, name, created_at FROM book_shelves WHERE user_id = ? ORDER BY created_at LIMIT 50').bind(user.id),
      db.prepare(`SELECT i.shelf_id, ${LIST_COLS} FROM book_shelf_items i JOIN book_shelves s ON s.id = i.shelf_id JOIN books b ON b.id = i.book_id WHERE s.user_id = ? ORDER BY i.added_at DESC LIMIT 500`).bind(user.id),
      ownedIdsStatement(db, user.id),
    ]);
    const owned = idSet(res[5].results);
    const withProgress = (b: any) => ({ ...toBook(b, owned.has(b.id)), progress: { current_page: b.current_page, total_pages: b.total_pages, percent: b.percent, last_read_at: b.last_read_at, finished_at: b.finished_at } });
    const progressRows = res[0].results || [];
    const items = res[4].results || [];
    const purchased = (res[1].results || []).map((b: any) => toBook(b, true));
    return Response.json({
      reading: progressRows.filter((b: any) => !b.finished_at).map(withProgress),
      finished: progressRows.filter((b: any) => b.finished_at).map(withProgress),
      purchased,
      saved: (res[2].results || []).map((b: any) => toBook(b, owned.has(b.id))),
      shelves: (res[3].results || []).map((s: any) => ({
        id: s.id,
        name: s.name,
        created_at: s.created_at,
        books: items.filter((i: any) => i.shelf_id === s.id).map((b: any) => toBook(b, owned.has(b.id))),
      })),
      // Older clients read `books`: everything the reader can open.
      books: purchased,
    });
  }

  // Browse / search. Also the default listing for older clients.
  const page = clampInt(params.get('page'), 1, 500, 1);
  const where: string[] = ['b.published = 1'];
  const binds: any[] = [];
  const category = (params.get('category') || '').trim();
  if (category) {
    where.push('b.category_id = (SELECT id FROM library_categories WHERE slug = ?)');
    binds.push(category);
  }
  const price = params.get('price');
  if (price === 'free') where.push('b.price <= 0');
  if (price === 'paid') where.push('b.price > 0');
  const q = (params.get('q') || '').trim().slice(0, 80);
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push("(b.title LIKE ? ESCAPE '\\' OR b.author LIKE ? ESCAPE '\\' OR b.tags LIKE ? ESCAPE '\\' OR b.subtitle LIKE ? ESCAPE '\\')");
    binds.push(like, like, like, like);
  }
  const sort = SORTS[params.get('sort') || ''] || SORTS.newest;
  const stmts = [
    db.prepare(`SELECT ${LIST_COLS} FROM books b WHERE ${where.join(' AND ')} ORDER BY ${sort} LIMIT ? OFFSET ?`).bind(...binds, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE),
  ];
  if (user) stmts.push(ownedIdsStatement(db, user.id));
  const res = await db.batch(stmts);
  const owned = user ? idSet(res[1].results) : new Set<number>();
  const rows = res[0].results || [];
  return Response.json({
    books: rows.slice(0, PAGE_SIZE).map((b: any) => toBook(b, owned.has(b.id))),
    page,
    hasMore: rows.length > PAGE_SIZE,
  });
};

// POST /api/books — admin uploads a book (multipart: file, [cover], title, ...).
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user || !isFullAdmin(user)) return Response.json({ error: 'Unauthorized' }, { status: 403 });

  const form = await request.formData();
  const file = form.get('file') as File | null;
  const cover = form.get('cover') as File | null;
  const title = String(form.get('title') || '').trim();

  if (!title) return Response.json({ error: 'Title is required.' }, { status: 400 });
  if (!file) return Response.json({ error: 'A book file is required.' }, { status: 400 });
  const ext = safeExt(file.name, 'pdf');
  if (!['pdf', 'epub'].includes(ext)) return Response.json({ error: 'Upload a PDF or EPUB file.' }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return Response.json({ error: 'Book file must be 80MB or smaller.' }, { status: 400 });

  const price = Math.max(0, Number(form.get('price') || 0) || 0);
  const accessType = String(form.get('access_type') || 'read') === 'download' ? 'download' : 'read';

  const fileKey = `library/files/${crypto.randomUUID()}.${safeExt(file.name, 'pdf')}`;
  await env.BUCKET.put(fileKey, file.stream(), { httpMetadata: { contentType: file.type || 'application/octet-stream' } });

  let coverKey: string | null = null;
  if (cover && cover.size > 0) {
    if (!cover.type.startsWith('image/')) return Response.json({ error: 'Cover must be an image.' }, { status: 400 });
    if (cover.size > MAX_COVER_BYTES) return Response.json({ error: 'Cover image must be 6MB or smaller.' }, { status: 400 });
    coverKey = `library/covers/${crypto.randomUUID()}.${safeExt(cover.name, 'jpg')}`;
    await env.BUCKET.put(coverKey, cover.stream(), { httpMetadata: { contentType: cover.type } });
  }

  const str = (k: string, max = 300) => String(form.get(k) || '').trim().slice(0, max);
  const num = (k: string) => {
    const v = Number(form.get(k));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
  };
  const categoryId = num('category_id');

  const result = await env.DB.prepare(
    `INSERT INTO books (title, subtitle, author, description, category, category_id, cover_key, file_key, file_name, file_type, file_size, price, access_type, published,
       language, pages, publisher, published_year, isbn, tags, level, featured, created_by)
     VALUES (?,?,?,?, COALESCE((SELECT name FROM library_categories WHERE id = ?), ?), ?, ?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,?)`,
  ).bind(
    title,
    str('subtitle'),
    str('author'),
    str('description', 5000),
    categoryId,
    str('category', 80),
    categoryId,
    coverKey,
    fileKey,
    file.name,
    file.type || 'application/octet-stream',
    file.size,
    price,
    accessType,
    form.get('published') === '0' ? 0 : 1,
    str('language', 40) || 'English',
    num('pages'),
    str('publisher', 120),
    num('published_year'),
    str('isbn', 20),
    str('tags', 300),
    str('level', 40),
    form.get('featured') === '1' ? 1 : 0,
    user.id,
  ).run();

  return Response.json({ id: result.meta.last_row_id, message: 'Book added.' }, { status: 201 });
};

// PATCH /api/books — admin updates metadata (not the file).
export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user || !isFullAdmin(user)) return Response.json({ error: 'Unauthorized' }, { status: 403 });

  const body = await request.json<any>().catch(() => null);
  const id = Number(body?.id);
  if (!id) return Response.json({ error: 'Book id is required.' }, { status: 400 });

  const fields: string[] = [];
  const binds: any[] = [];
  for (const key of ['title', 'subtitle', 'author', 'description', 'language', 'publisher', 'isbn', 'tags', 'level'] as const) {
    if (typeof body[key] === 'string') { fields.push(`${key} = ?`); binds.push(body[key].trim().slice(0, key === 'description' ? 5000 : 300)); }
  }
  if (typeof body.category === 'string') { fields.push('category = ?'); binds.push(body.category.trim().slice(0, 80)); }
  if (body.category_id !== undefined) {
    const cid = Number(body.category_id) || null;
    fields.push('category_id = ?', 'category = COALESCE((SELECT name FROM library_categories WHERE id = ?), category)');
    binds.push(cid, cid);
  }
  for (const key of ['pages', 'published_year'] as const) {
    if (body[key] !== undefined) { const v = Math.floor(Number(body[key])); fields.push(`${key} = ?`); binds.push(Number.isFinite(v) && v > 0 ? v : null); }
  }
  if (body.featured !== undefined) { fields.push('featured = ?'); binds.push(body.featured ? 1 : 0); }
  if (body.price !== undefined) { fields.push('price = ?'); binds.push(Math.max(0, Number(body.price) || 0)); }
  if (body.access_type !== undefined) { fields.push('access_type = ?'); binds.push(body.access_type === 'download' ? 'download' : 'read'); }
  if (body.published !== undefined) { fields.push('published = ?'); binds.push(body.published ? 1 : 0); }
  if (!fields.length) return Response.json({ error: 'No changes provided.' }, { status: 400 });

  fields.push("updated_at = datetime('now')");
  binds.push(id);
  await env.DB.prepare(`UPDATE books SET ${fields.join(', ')} WHERE id = ?`).bind(...binds).run();
  return Response.json({ message: 'Book updated.' });
};

// DELETE /api/books — admin deletes a book + its R2 objects.
export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user || !isFullAdmin(user)) return Response.json({ error: 'Unauthorized' }, { status: 403 });

  const body = await request.json<{ id?: number }>().catch(() => null);
  const id = Number(body?.id);
  if (!id) return Response.json({ error: 'Book id is required.' }, { status: 400 });

  const row = await env.DB.prepare('SELECT file_key, cover_key FROM books WHERE id = ?').bind(id).first<any>();
  if (row) {
    try { if (row.file_key) await env.BUCKET.delete(row.file_key); } catch { /* ignore */ }
    try { if (row.cover_key) await env.BUCKET.delete(row.cover_key); } catch { /* ignore */ }
  }
  await env.DB.prepare('DELETE FROM books WHERE id = ?').bind(id).run();
  return Response.json({ message: 'Book deleted.' });
};
