/**
 * Set by `vite.config.ts`'s `define` at build time: the language of the card scans this bundle carries (`MC_CARD_LANG`, default "en"). Read it through
 * `art/card-language.ts`'s `cardLanguage()`.
 */
declare const __CARD_LANG__: string;

/**
 * Every language whose card scans this bundle carries, comma-separated (`MC_CARD_LANGS`; the build language alone when
 * unset). Read it through `art/card-language.ts`'s `availableCardLanguages()`.
 */
declare const __CARD_LANGS__: string;
