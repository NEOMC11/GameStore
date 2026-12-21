(function () {
  'use strict';
  var KEY = 'bratoll_help_seen';
  var btn = document.getElementById('help-btn');
  var modal = document.getElementById('help-modal');
  if (!btn || !modal) return;
  var seen = false;
  try { seen = localStorage.getItem(KEY) === '1'; } catch (e) {}
  if (!seen) btn.classList.add('attract');

  function open() {
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    btn.classList.remove('attract');
    try { localStorage.setItem(KEY, '1'); } catch (e) {}
    document.getElementById('help-ok').focus();
  }
  function close() {
    modal.hidden = true;
    document.body.style.overflow = '';
    btn.focus();
  }
  btn.addEventListener('click', open);
  document.getElementById('help-close').addEventListener('click', close);
  document.getElementById('help-ok').addEventListener('click', close);
  modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) close(); });
})();
