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
    dlg.showModal();   // il fuoco va su "Più tardi": un Invio per sbaglio non riavvia
  }
  $('upLater').addEventListener('click', () => dlg.close());
  $('upGo').addEventListener('click', () => window.api.installUpdate());
  window.api.onUpdate(show);
  window.api.updateStatus().then(show);   // se il download è finito prima che la pagina fosse pronta
})();
