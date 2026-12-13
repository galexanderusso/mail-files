// The text of a PDF, page by page, read with the PDF reader of the library "unpdf" (the same that Tresorit Files
// uses). This is the one reader that is not written for this connector. It runs only inside the reading thread,
// which the connector stops from outside when a document takes too long or too much.
import { Unreadable } from './zip.js';

export async function pdfText(buf, limits) {
  const { getDocumentProxy } = await import('unpdf');
  let doc;
  // What the reader says while it works is listened to for one thing only: that a font could not be loaded because
  // its table of letters is not inside the file (text from some programs in China, Japan and Korea is stored so).
  // The reader then gives no text for that font and says nothing else. Nothing of what it says is passed on.
  let lettersMissing = false; let hadText = false;
  const own = { log: console.log, warn: console.warn, error: console.error };
  const hear = (...a) => { try { if (/translateFont failed|Error during font loading/.test(a.map(String).join(' '))) lettersMissing = true; } catch { /* not for us */ } };
  console.log = hear; console.warn = hear; console.error = hear;
  try {
  try { doc = await getDocumentProxy(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), { isEvalSupported: false, verbosity: 1 }); } catch (e) {
    // (What the reader says is not passed on: only which of two things it was.)
    if ((e && e.name === 'PasswordException') || /password/i.test(String(e && e.message))) throw new Unreadable('password', 'the PDF is protected by a password');
    throw new Unreadable('damaged', 'the PDF cannot be read (it is damaged, or not a PDF)');
  }
  const pages = Math.min(doc.numPages, limits.pages);
  const out = []; let length = 0;
  for (let p = 1; p <= pages && length < limits.chars; p++) {
    let t = '';
    try { const page = await doc.getPage(p); const content = await page.getTextContent(); t = content.items.filter((it) => it.str != null).map((it) => it.str + (it.hasEOL ? '\n' : '')).join(''); if (/\S/.test(t)) hadText = true; try { page.cleanup(); } catch { /* ignore */ } } catch { t = ''; } // a page that cannot be read is passed over
    if (t) { out.push(t, '\n'); length += t.length + 1; }
  }
  try { await doc.destroy(); } catch { /* ignore */ }
  // lettersMissing: a font's table of letters is not inside the file. hadText: a page gave something written.
  return { text: out.join('').slice(0, limits.chars), pages: doc.numPages, taken: pages, lettersMissing, hadText };
  } finally { console.log = own.log; console.warn = own.warn; console.error = own.error; }
}
