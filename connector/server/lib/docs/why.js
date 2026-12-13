// Why a PDF without text is without text, in the words that are noted with it. Two kinds are told apart, and the
// status counts them by these words. (This file names nothing of the system: the reading thread loads it too.)
export const PDF_PICTURES = 'the PDF holds no text: its pages are pictures (a scan, for example), and pictures are not read';
export const PDF_LETTERS = 'the PDF holds text that cannot be read as letters: the tables that say which letter is which are not inside the file';
// What versions before rc.8 noted for every PDF without text. Such a PDF is looked at once more.
export const PDF_OLDER = 'the PDF holds no text (';
