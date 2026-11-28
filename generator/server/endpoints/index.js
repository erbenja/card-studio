// Every Studio endpoint. One handler per file: read the request, call one service, return the result.
import e0 from './static.get.js';
import e1 from './symbols.get.js';
import e2 from './config.get.js';
import e3 from './uploads.post.js';
import e4 from './files.get.js';
import e5 from './extract.post.js';
import e6 from './render.post.js';
import e7 from './cards.list.js';
import e8 from './cards.save.js';
import e9 from './cards.get.js';
import e10 from './cards.png.js';
import e11 from './cards.thumb.js';
import e12 from './cards.delete.js';
import e13 from './cards.pair.js';
import e14 from './cards.patch.js';
import e15 from './cards.zip.js';
import e16 from './art.list.js';
import e17 from './art.add.js';
import e18 from './art.delete.js';
import e19 from './art.thumb.js';
import e20 from './art.pair.js';
import e21 from './art.match.js';
import e22 from './art.zip.js';
import e23 from './art.download.js';
import e24 from './settings.get.js';
import e25 from './settings.post.js';
import e26 from './cards.export.js';
import e27 from './cards.import.js';
import e28 from './set-symbols.list.js';
import e29 from './set-symbols.file.js';

// Paths match whole segments, so order does not matter.
export default [e0, e1, e2, e3, e4, e5, e6, e7, e8, e9, e10, e11, e12, e13, e14, e15, e16, e17, e18, e19, e20, e21, e22, e23, e24, e25, e26, e27, e28, e29].flat();
