/**
 * Prints only the element marked with the `print-area` class (see index.css), so a ledger or
 * statement prints without the menu, header and forms around it.
 */
export function printSection() {
  const cls = 'print-section-only';
  document.body.classList.add(cls);
  const done = () => {
    document.body.classList.remove(cls);
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
  // Some browsers return from print() before 'afterprint'; clear the class anyway shortly after.
  window.setTimeout(done, 1000);
}
