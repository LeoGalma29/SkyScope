// Squawk - avviso di nuova versione, al posto della finestrella di sistema
(() => {
  const dlg = $('update');
  let shown = false;
  function show(u) {
    if (!u || shown) return;
    shown = true;
    applyI18n(dlg);
    $('upFrom').textContent = u.from;
    $('upTo').textContent = u.to;
    // le note arrivano da GitHub come HTML: si tiene solo il testo, riga per riga
    const doc = new DOMParser().parseFromString(u.notes || '', 'text/html');
    const found = [...doc.querySelectorAll('li, p, h1, h2, h3')].filter(n => !n.querySelector('li, p'));
    const lines = (found.length ? found : [doc.body]).map(n => n.textContent.trim()).filter(x => x && x !== 'No content.');
    $('upNotes').replaceChildren(...lines.map(x => Object.assign(document.createElement('li'), { textContent:x })));
    $('upWhat').hidden = !lines.length;
    dlg.showModal();
    $('upLater').focus();   // il fuoco va su "Più tardi": un Invio per sbaglio non riavvia
  }
  $('upLater').addEventListener('click', () => dlg.close());
  $('upGo').addEventListener('click', () => window.api.installUpdate());
  window.api.onUpdate(show);
  window.api.updateStatus().then(show);   // se il download è finito prima che la pagina fosse pronta
})();
