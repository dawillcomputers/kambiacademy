// Shared helpers for the e-library API (functions/api/books*).

export const LIST_COLS =
  'b.id, b.title, b.subtitle, b.author, b.description, b.category, b.category_id, b.cover_key, b.file_type, b.price, b.access_type, b.pages, b.language, b.level, b.featured, b.read_count, b.rating_avg, b.rating_count, b.published, b.created_at';

export const coverUrl = (key?: string | null) => (key ? `/api/books/file?cover=${encodeURIComponent(key)}` : null);

export const formatOf = (fileType?: string | null) => {
  const t = (fileType || '').toLowerCase();
  if (t.includes('pdf')) return 'pdf';
  if (t.includes('epub')) return 'epub';
  return 'file';
};

export const toBook = (row: any, owned: boolean) => {
  const price = Number(row.price) || 0;
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle || '',
    author: row.author || '',
    description: row.description || '',
    category: row.category || '',
    category_id: row.category_id ?? null,
    price,
    isFree: price <= 0,
    access_type: row.access_type,
    format: formatOf(row.file_type),
    file_type: row.file_type,
    pages: row.pages ?? null,
    language: row.language || 'English',
    level: row.level || '',
    featured: Number(row.featured) === 1,
    read_count: Number(row.read_count) || 0,
    rating_avg: Math.round((Number(row.rating_avg) || 0) * 10) / 10,
    rating_count: Number(row.rating_count) || 0,
    cover_url: coverUrl(row.cover_key),
    published: Number(row.published),
    created_at: row.created_at,
    owned: owned || price <= 0,
  };
};

// One indexed read of the book ids a user has paid for.
export const ownedIdsStatement = (db: D1Database, userId: number) =>
  db.prepare("SELECT book_id FROM book_purchases WHERE user_id = ? AND status = 'success'").bind(userId);

export const idSet = (rows: any[] | undefined) => new Set((rows || []).map((r) => Number(r.book_id)));

// "Amara Kalu" -> "Amara K." so reviews never show a full name.
export const shortName = (name?: string | null) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Reader';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
};

export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};
