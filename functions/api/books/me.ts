import { getAuthUser, isFullAdmin } from '../../_shared/auth';
import { clampInt } from '../../_shared/library';

interface Env {
  DB: D1Database;
}

const MAX_SHELVES = 30;
const bad = (error: string, status = 400) => Response.json({ error }, { status });

// POST /api/books/me — a reader's own library actions.
// { action: 'open', bookId }                         start or resume a book (counts a first read)
// { action: 'progress', bookId, page, totalPages }   save the page the reader is on
// { action: 'finish', bookId, finished }             mark finished / not finished
// { action: 'bookmark', bookId, page, note }         add a bookmark
// { action: 'unbookmark', bookmarkId }               remove a bookmark
// { action: 'save' | 'unsave', bookId }              save for later
// { action: 'shelf_create', name }                   new shelf
// { action: 'shelf_rename', shelfId, name }
// { action: 'shelf_delete', shelfId }
// { action: 'shelf_add' | 'shelf_remove', shelfId, bookId }
// { action: 'review', bookId, rating, body }         rate a book you have opened
// { action: 'review_delete', bookId }
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user) return bad('Sign in to use your library.', 401);
  const db = env.DB;
  const body = await request.json<any>().catch(() => null);
  if (!body?.action) return bad('Action is required.');
  const bookId = Number(body.bookId) || 0;
  const uid = user.id;
  const admin = isFullAdmin(user) ? 1 : 0;

  switch (body.action) {
    case 'open': {
      if (!bookId) return bad('Book id is required.');
      const ins = await db
        .prepare(
          // Only books the reader may open: free, bought, or any book for an admin.
          `INSERT OR IGNORE INTO book_reading_progress (user_id, book_id, current_page, total_pages)
           SELECT ?, b.id, 1, b.pages FROM books b WHERE b.id = ? AND (b.published = 1 OR ? = 1)
             AND (? = 1 OR b.price <= 0 OR EXISTS (SELECT 1 FROM book_purchases bp WHERE bp.user_id = ? AND bp.book_id = b.id AND bp.status = 'success'))`,
        )
        .bind(uid, bookId, admin, admin, uid)
        .run();
      if (ins.meta.changes === 1) {
        await db.prepare('UPDATE books SET read_count = read_count + 1 WHERE id = ?').bind(bookId).run();
      } else {
        await db.prepare("UPDATE book_reading_progress SET last_read_at = datetime('now') WHERE user_id = ? AND book_id = ?").bind(uid, bookId).run();
      }
      const progress = await db.prepare('SELECT current_page, total_pages, percent, finished_at FROM book_reading_progress WHERE user_id = ? AND book_id = ?').bind(uid, bookId).first();
      if (!progress) return bad('This book needs to be bought before you can open it.', 403);
      return Response.json({ progress });
    }

    case 'progress': {
      if (!bookId) return bad('Book id is required.');
      const total = clampInt(body.totalPages, 1, 100000, 0) || null;
      const page = clampInt(body.page, 1, total || 100000, 1);
      const percent = total ? Math.min(100, Math.round((page / total) * 1000) / 10) : 0;
      await db
        .prepare(
          `UPDATE book_reading_progress SET current_page = ?, total_pages = COALESCE(?, total_pages), percent = ?, last_read_at = datetime('now')
           WHERE user_id = ? AND book_id = ?`,
        )
        .bind(page, total, percent, uid, bookId)
        .run();
      return Response.json({ ok: true, percent });
    }

    case 'finish': {
      if (!bookId) return bad('Book id is required.');
      await db
        .prepare(
          body.finished === false
            ? 'UPDATE book_reading_progress SET finished_at = NULL WHERE user_id = ? AND book_id = ?'
            : "UPDATE book_reading_progress SET finished_at = datetime('now'), percent = 100 WHERE user_id = ? AND book_id = ?",
        )
        .bind(uid, bookId)
        .run();
      return Response.json({ ok: true });
    }

    case 'bookmark': {
      if (!bookId) return bad('Book id is required.');
      const page = clampInt(body.page, 1, 100000, 1);
      const note = String(body.note || '').trim().slice(0, 500);
      // Only books the reader has opened can be bookmarked.
      const res = await db
        .prepare(
          `INSERT INTO book_bookmarks (user_id, book_id, page, note)
           SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM book_reading_progress WHERE user_id = ? AND book_id = ?)
             AND (SELECT COUNT(*) FROM book_bookmarks WHERE user_id = ? AND book_id = ?) < 200`,
        )
        .bind(uid, bookId, page, note, uid, bookId, uid, bookId)
        .run();
      if (!res.meta.changes) return bad('Open the book before adding bookmarks.');
      return Response.json({ id: res.meta.last_row_id, page, note });
    }

    case 'unbookmark': {
      await db.prepare('DELETE FROM book_bookmarks WHERE id = ? AND user_id = ?').bind(Number(body.bookmarkId) || 0, uid).run();
      return Response.json({ ok: true });
    }

    case 'save':
    case 'unsave': {
      if (!bookId) return bad('Book id is required.');
      await db
        .prepare(
          body.action === 'save'
            ? 'INSERT OR IGNORE INTO book_saved (user_id, book_id) SELECT ?, id FROM books WHERE id = ? AND published = 1'
            : 'DELETE FROM book_saved WHERE user_id = ? AND book_id = ?',
        )
        .bind(uid, bookId)
        .run();
      return Response.json({ ok: true, saved: body.action === 'save' });
    }

    case 'shelf_create': {
      const name = String(body.name || '').trim().slice(0, 60);
      if (!name) return bad('Give the shelf a name.');
      const res = await db
        .prepare('INSERT INTO book_shelves (user_id, name) SELECT ?, ? WHERE (SELECT COUNT(*) FROM book_shelves WHERE user_id = ?) < ?')
        .bind(uid, name, uid, MAX_SHELVES)
        .run();
      if (!res.meta.changes) return bad(`You can have up to ${MAX_SHELVES} shelves.`);
      const shelfId = res.meta.last_row_id;
      if (bookId) {
        await db.prepare('INSERT OR IGNORE INTO book_shelf_items (shelf_id, book_id) SELECT ?, id FROM books WHERE id = ? AND published = 1').bind(shelfId, bookId).run();
      }
      return Response.json({ id: shelfId, name });
    }

    case 'shelf_rename': {
      const name = String(body.name || '').trim().slice(0, 60);
      if (!name) return bad('Give the shelf a name.');
      await db.prepare('UPDATE book_shelves SET name = ? WHERE id = ? AND user_id = ?').bind(name, Number(body.shelfId) || 0, uid).run();
      return Response.json({ ok: true });
    }

    case 'shelf_delete': {
      await db.prepare('DELETE FROM book_shelves WHERE id = ? AND user_id = ?').bind(Number(body.shelfId) || 0, uid).run();
      return Response.json({ ok: true });
    }

    case 'shelf_add':
    case 'shelf_remove': {
      const shelfId = Number(body.shelfId) || 0;
      if (!shelfId || !bookId) return bad('Shelf and book are required.');
      const res = await db
        .prepare(
          body.action === 'shelf_add'
            ? `INSERT OR IGNORE INTO book_shelf_items (shelf_id, book_id)
               SELECT s.id, ? FROM book_shelves s WHERE s.id = ? AND s.user_id = ? AND EXISTS (SELECT 1 FROM books WHERE id = ? AND published = 1)`
            : 'DELETE FROM book_shelf_items WHERE book_id = ? AND shelf_id = (SELECT id FROM book_shelves WHERE id = ? AND user_id = ?)',
        )
        .bind(...(body.action === 'shelf_add' ? [bookId, shelfId, uid, bookId] : [bookId, shelfId, uid]))
        .run();
      return Response.json({ ok: true, changed: res.meta.changes });
    }

    case 'review': {
      if (!bookId) return bad('Book id is required.');
      const rating = clampInt(body.rating, 1, 5, 0);
      if (!rating) return bad('Pick a rating from 1 to 5.');
      const text = String(body.body || '').trim().slice(0, 2000);
      const res = await db
        .prepare(
          `INSERT INTO book_reviews (book_id, user_id, rating, body)
           SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM book_reading_progress WHERE user_id = ? AND book_id = ?)
           ON CONFLICT (book_id, user_id) DO UPDATE SET rating = excluded.rating, body = excluded.body, updated_at = datetime('now')`,
        )
        .bind(bookId, uid, rating, text, uid, bookId)
        .run();
      if (!res.meta.changes) return bad('Open the book before reviewing it.');
      await refreshRating(db, bookId);
      return Response.json({ ok: true });
    }

    case 'review_delete': {
      if (!bookId) return bad('Book id is required.');
      await db.prepare('DELETE FROM book_reviews WHERE book_id = ? AND user_id = ?').bind(bookId, uid).run();
      await refreshRating(db, bookId);
      return Response.json({ ok: true });
    }

    default:
      return bad('Unknown action.');
  }
};

const refreshRating = (db: D1Database, bookId: number) =>
  db
    .prepare(
      `UPDATE books SET
         rating_avg = COALESCE((SELECT AVG(rating) FROM book_reviews WHERE book_id = ?), 0),
         rating_count = (SELECT COUNT(*) FROM book_reviews WHERE book_id = ?)
       WHERE id = ?`,
    )
    .bind(bookId, bookId, bookId)
    .run();
