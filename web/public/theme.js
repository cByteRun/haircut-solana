// Runs before the first paint so the page never flashes the other theme. A file, not inline: the CSP allows own scripts only.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('haircut:theme'); } catch (e) { /* storage blocked: follow the system */ }
  var dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle('dark', dark);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0d0f14' : '#f5f6f8');
})();
