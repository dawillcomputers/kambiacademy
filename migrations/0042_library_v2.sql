-- E-library v2: categories, richer book details, reading progress,
-- bookmarks, saved books, personal shelves and reviews.
-- Every list the app reads has an index, so queries stay small on D1.

CREATE TABLE IF NOT EXISTS library_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  icon TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO library_categories (slug, name, icon, sort_order) VALUES
  ('technology', 'Technology', '💻', 1),
  ('business', 'Business', '📈', 2),
  ('finance', 'Finance', '💰', 3),
  ('science', 'Science', '🔬', 4),
  ('education', 'Education', '🎓', 5),
  ('self-development', 'Self development', '🌱', 6),
  ('fiction', 'Fiction', '📖', 7),
  ('history', 'History', '🏛️', 8),
  ('health', 'Health', '🩺', 9),
  ('languages', 'Languages', '🗣️', 10);

ALTER TABLE books ADD COLUMN category_id INTEGER REFERENCES library_categories(id) ON DELETE SET NULL;
ALTER TABLE books ADD COLUMN subtitle TEXT;
ALTER TABLE books ADD COLUMN language TEXT DEFAULT 'English';
ALTER TABLE books ADD COLUMN pages INTEGER;
ALTER TABLE books ADD COLUMN publisher TEXT;
ALTER TABLE books ADD COLUMN published_year INTEGER;
ALTER TABLE books ADD COLUMN isbn TEXT;
ALTER TABLE books ADD COLUMN tags TEXT;
ALTER TABLE books ADD COLUMN level TEXT;
ALTER TABLE books ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN read_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN rating_avg REAL NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0;

-- Map any existing free-text categories onto the new list where the names match.
UPDATE books SET category_id = (
  SELECT c.id FROM library_categories c WHERE lower(c.name) = lower(trim(books.category))
) WHERE category_id IS NULL AND category IS NOT NULL AND category <> '';

CREATE INDEX IF NOT EXISTS idx_books_pub_created ON books(published, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_books_pub_category ON books(published, category_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_books_pub_featured ON books(published, featured, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_books_pub_popular ON books(published, read_count DESC);
CREATE INDEX IF NOT EXISTS idx_books_pub_price ON books(published, price, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_book_purchases_user_status ON book_purchases(user_id, status, book_id);

CREATE TABLE IF NOT EXISTS book_reading_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  current_page INTEGER NOT NULL DEFAULT 1,
  total_pages INTEGER,
  percent REAL NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_read_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_book_progress_user_recent ON book_reading_progress(user_id, last_read_at DESC);

CREATE TABLE IF NOT EXISTS book_bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_book_bookmarks_user_book ON book_bookmarks(user_id, book_id, page);

CREATE TABLE IF NOT EXISTS book_saved (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_book_saved_user_recent ON book_saved(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS book_shelves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_book_shelves_user ON book_shelves(user_id, created_at);

CREATE TABLE IF NOT EXISTS book_shelf_items (
  shelf_id INTEGER NOT NULL REFERENCES book_shelves(id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (shelf_id, book_id)
);

CREATE TABLE IF NOT EXISTS book_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (book_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_book_reviews_book_recent ON book_reviews(book_id, created_at DESC);
