// Squawk - avvio: parte quando tutti i moduli sono collegati
refreshAll();
renderList([], 0);
requestAnimationFrame(frame);
setInterval(tick, 250);
setInterval(typeTick, 900);
setInterval(regTick, 1500);
if (!store.get('welcomed', 0)) openWelcome();
