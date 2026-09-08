/**
 * The print stylesheet for the picking list, scoped to this screen by living
 * in this component: it is only ever rendered on /picking, so `globals.css`
 * stays free of rules that exist for one page.
 *
 * Written through `dangerouslySetInnerHTML` because React escapes text
 * children, and an escaped `>` would turn a CSS combinator into `&gt;`.
 *
 * What it does: drop the chrome (rail, topbar, every control), give the sheet
 * the whole page, and keep a product line from being split across two sheets of
 * paper — a half-printed line is a mis-picked order.
 */
const PRINT_CSS = `
@media print {
  @page { margin: 12mm; }

  aside,
  header,
  [data-picking-no-print] {
    display: none !important;
  }

  main {
    max-width: none !important;
    padding: 0 !important;
  }

  [data-picking-grid] {
    display: block !important;
  }

  [data-picking-panel] {
    border: 0 !important;
    box-shadow: none !important;
    margin: 0 0 10mm !important;
    padding: 0 !important;
    break-inside: auto;
  }

  [data-picking-row] {
    break-inside: avoid;
    page-break-inside: avoid;
  }

  [data-picking-sheet] a {
    color: inherit;
    text-decoration: none;
  }
}
`;

export function PickingPrintStyles() {
  return <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />;
}
