// Rota la foto de perfil (cada minuto) y el banner destacado (cada 6 s)
(function () {
  const gif = () => './img/profile/gif' + (Math.floor(Date.now() / 60000) % 4 + 1) + '.gif';
  let ultimo = -1;
  function tick() {
    document.querySelectorAll('img').forEach(img => {
      if (/img\/profile\/gif\d\.gif/.test(img.getAttribute('src') || '') && img.getAttribute('src') !== gif()) img.src = gif();
    });
    const banner = document.querySelector('.hero-banner');
    if (!banner || typeof addonsData === 'undefined') return;
    let lista = addonsData.filter(a => a.featured && a.cover_image);
    if (lista.length < 2) lista = addonsData.filter(a => a.cover_image).slice(0, 6);
    const i = Math.floor(Date.now() / 6000) % lista.length;
    if (i === ultimo && banner.dataset.id) return;
    ultimo = i;
    const a = lista[i], img = banner.querySelector('.hero-img');
    banner.dataset.id = a.id;
    banner.onclick = () => viewAddon(a.id);
    banner.querySelector('.hero-title').textContent = a.title;
    banner.querySelector('.hero-sub').textContent = (a.description || '').substring(0, 60) + '...';
    img.removeAttribute('data-src');
    img.src = a.cover_image;
  }
  tick();
  setInterval(tick, 1000);
})();
