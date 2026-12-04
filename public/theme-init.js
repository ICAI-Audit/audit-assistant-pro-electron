// Applies the remembered theme before the first paint. A file, not an inline script: the packaged CSP allows 'self' only.
(function () {
  var theme = 'light';
  try { if (localStorage.getItem('vera-color-mode') === 'dark') theme = 'dark'; } catch (e) { /* default */ }
  var root = document.documentElement;
  root.classList.add(theme);
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
})();
