# @zeruhur/tsundoku-ebooks

Metadata from ebook files for [Tsundoku](https://github.com/zeruhur/tsundoku): title, authors, language, ISBN, ASIN, series and length from EPUB 2 and 3 (OPF, Calibre series), PDF (info dictionary, page count), MOBI, AZW and AZW3 (MOBI and EXTH headers), with a fallback on the file name.

Bytes in, metadata out: no file system and no network, so it works in Node and in the browser.

```ts
import { readEbook, describeFile } from '@zeruhur/tsundoku-ebooks';

const meta = readEbook('Calvino - Le citta invisibili.epub', bytes);   // bytes: Uint8Array
```

See the [specification](https://github.com/zeruhur/tsundoku/blob/main/docs/SPEC.md), section 12.

MIT license.
