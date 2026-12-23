import { getAuthUser, isFullAdmin } from '../../_shared/auth';

interface Env {
  DB: D1Database;
}

const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

// GET /api/books/categories — public list with published-book counts.
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const { results } = await env.DB.prepare(
    'SELECT c.id, c.slug, c.name, c.icon, c.sort_order, (SELECT COUNT(*) FROM books x WHERE x.published = 1 AND x.category_id = c.id) AS book_count FROM library_categories c ORDER BY c.sort_order, c.name',
  ).all();
  return Response.json({ categories: results || [] }, { headers: { 'Cache-Control': 'public, max-age=60' } });
};

// POST /api/books/categories — admin adds a category { name, icon }.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user || !isFullAdmin(user)) return Response.json({ error: 'Unauthorized' }, { status: 403 });
  const body = await request.json<any>().catch(() => null);
  const name = String(body?.name || '').trim().slice(0, 60);
  const slug = slugify(name);
  if (!name || !slug) return Response.json({ error: 'Category name is required.' }, { status: 400 });
  const res = await env.DB.prepare(
    'INSERT OR IGNORE INTO library_categories (slug, name, icon, sort_order) VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM library_categories))',
  ).bind(slug, name, String(body?.icon || '').slice(0, 8) || null).run();
  if (!res.meta.changes) return Response.json({ error: 'That category already exists.' }, { status: 409 });
  return Response.json({ id: res.meta.last_row_id, slug, name }, { status: 201 });
};

// PATCH /api/books/categories — admin renames { id, name, icon }.
export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user || !isFullAdmin(user)) return Response.json({ error: 'Unauthorized' }, { status: 403 });
  const body = await request.json<any>().catch(() => null);
  const id = Number(body?.id);
  const name = String(body?.name || '').trim().slice(0, 60);
  if (!id || !name) return Response.json({ error: 'Category id and name are required.' }, { status: 400 });
  await env.DB.batch([
    env.DB.prepare('UPDATE library_categories SET name = ?, icon = COALESCE(?, icon) WHERE id = ?').bind(name, body?.icon ? String(body.icon).slice(0, 8) : null, id),
    env.DB.prepare('UPDATE books SET category = ? WHERE category_id = ?').bind(name, id),
  ]);
  return Response.json({ ok: true });
};

// DELETE /api/books/categories — admin removes { id }; its books become uncategorised.
export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getAuthUser(request, env.DB);
  if (!user || !isFullAdmin(user)) return Response.json({ error: 'Unauthorized' }, { status: 403 });
  const body = await request.json<any>().catch(() => null);
  const id = Number(body?.id);
  if (!id) return Response.json({ error: 'Category id is required.' }, { status: 400 });
  await env.DB.batch([
    env.DB.prepare('UPDATE books SET category_id = NULL WHERE category_id = ?').bind(id),
    env.DB.prepare('DELETE FROM library_categories WHERE id = ?').bind(id),
  ]);
  return Response.json({ ok: true });
};
