/**
 * Sanitizes PDF-extracted, OCR-recognized, or user-pasted text by stripping
 * formatting artifacts, invisible Unicode controls, broken icon glyphs,
 * redundant whitespace, and line-wrap hyphenation before parsing, scoring,
 * or sending content to the Gemini API.
 */
export function sanitizeExtractedText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';

  const cleaned = raw
    // 1. Remove BOM, zero-width / directional formatting controls, and soft hyphens
    .replace(/[\uFEFF\u200B-\u200F\u202A-\u202E\u2060-\u206F\u00AD]/g, '')
    // 2. Remove replacement glyphs and stray ASCII control chars (keep \n, \r, \t)
    .replace(/\uFFFD/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    // 3. Normalize CRLF / CR line endings to LF
    .replace(/\r\n?/g, '\n')
    // 4. Expand PDF typographic ligatures
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    .replace(/\uFB05/g, 'st')
    .replace(/\uFB06/g, 'st')
    // 5. Normalize smart quotes and typographic dashes
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, '-')
    // 6. Convert tabs and exotic Unicode spaces into standard ASCII space
    .replace(/[\t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    // 7. Normalize leading PDF/OCR bullet characters & Wingdings PUA bullets to "- "
    .replace(
      /^[ ]*[\u2022\u2023\u2043\u2219\u25AA\u25AB\u25CF\u25CB\u25E6\u25A0\u2756\u27A2\u27A4\uF0B7\uF0A7\uF0D8\uF0FC][ ]*/gm,
      '- '
    )
    // 8. Strip remaining Private Use Area icon glyphs (Canva/FontAwesome/LaTeX symbols)
    .replace(/[\uE000-\uF8FF]/g, ' ')
    // 9. Rejoin words split across PDF line breaks with a trailing hyphen
    .replace(/([a-zA-Z]{2,})-\n[ ]*([a-z]{2,})/g, '$1$2')
    // 10. Remove decorative horizontal rules / repeated divider artifacts
    .replace(/^[ ]*[-_=~*.•|]{4,}[ ]*$/gm, '')
    // 11. Collapse repeated inline spaces, clean punctuation spacing, trim lines, drop noise-only lines
    .split('\n')
    .map((line) =>
      line
        .replace(/[ ]{2,}/g, ' ')
        .replace(/ +([,;:])/g, '$1')
        .trim()
    )
    .filter((line) => !line || /[a-zA-Z0-9]/.test(line))
    .join('\n')
    // 12. Collapse 3+ consecutive newlines to a single blank line
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return cleaned;
}
