/** What one file says about its book. Every field is optional except `authors` and `notes`. */
export interface EbookMetadata {
  kind: 'epub' | 'pdf' | 'mobi';
  title?: string;
  authors: string[];
  /** As written in the file: `it`, `it-IT`, `ita`. */
  language?: string;
  isbn?: string;
  asin?: string;
  series?: { name: string; number: number };
  /** Exact page count (PDF). */
  pages?: number;
  /** Words of the text (EPUB, with `countWords`). */
  words?: number;
  /** What could not be read, in a few words. */
  notes: string[];
}

export interface ReadOptions {
  /** Count the words of an EPUB (SPEC 12.2, `--count-words`). */
  countWords?: boolean;
}
