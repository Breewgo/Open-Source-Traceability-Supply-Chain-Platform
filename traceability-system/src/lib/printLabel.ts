// Opens the browser's print dialog for a label that's already on the page, and
// calls done() once printing is over.
//
// Desktop Chrome, Firefox and Safari block inside window.print() until the dialog
// closes, but some mobile browsers return right away. So the label is only cleared
// on "afterprint", not right after print() returns, and the QR image is decoded
// first so the print preview never shows an empty box.
export async function printLabel(sheet: HTMLElement | null, done: () => void) {
  const images = sheet ? [...sheet.querySelectorAll("img")] : [];
  await Promise.all(images.map((img) => img.decode?.().catch(() => {})));
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    window.removeEventListener("afterprint", finish);
    done();
  };
  window.addEventListener("afterprint", finish);
  try {
    window.print();
  } catch (e) {
    finish();
    throw e;
  }
}
