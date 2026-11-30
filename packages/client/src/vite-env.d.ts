/** Build-time variables the client reads from `import.meta.env` beyond Vite's own. */
interface ImportMetaEnv {
  /** The 3D table's own version (`table-version.json`), set only by `pnpm table:ship`; the table shows it in a corner. */
  readonly VITE_TABLE_VERSION?: string;
}
