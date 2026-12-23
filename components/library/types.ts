export interface LibraryBook {
  id: number;
  title: string;
  subtitle: string;
  author: string;
  description: string;
  category: string;
  category_id: number | null;
  price: number;
  isFree: boolean;
  access_type: 'read' | 'download';
  format: 'pdf' | 'epub' | 'file';
  file_type?: string;
  pages: number | null;
  language: string;
  level: string;
  featured: boolean;
  read_count: number;
  rating_avg: number;
  rating_count: number;
  cover_url: string | null;
  created_at: string;
  owned: boolean;
  progress?: { current_page: number; total_pages: number | null; percent: number; last_read_at: string; finished_at?: string | null };
}

export interface LibraryCategory {
  id: number;
  slug: string;
  name: string;
  icon: string | null;
  book_count: number;
}

export interface Bookmark {
  id: number;
  page: number;
  note: string;
  created_at: string;
}

export const priceLabel = (b: Pick<LibraryBook, 'isFree' | 'price'>) => (b.isFree ? 'Free' : `$${b.price.toFixed(2)}`);
