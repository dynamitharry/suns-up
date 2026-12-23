const special: Record<string, string> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i" };
/** Spelling without case, accents or punctuation, so "Goteborg" finds Göteborg. */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[ßæœøłđðþı]/g, (c) => special[c])
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
