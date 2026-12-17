const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let departure;

function leave(url, delay) {
  if (reduced.matches) {
    location.assign(url);
    return;
  }
  departure = setTimeout(() => location.assign(url), delay);
}

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const tile = event.target.closest('.tile');
  if (tile) {
    event.preventDefault();
    if (departure) return;
    tile.classList.add('opening');
    leave(tile.href, 125);
  }
});

function reset() {
  clearTimeout(departure);
  departure = undefined;
  document.querySelector('.opening')?.classList.remove('opening');
}
window.addEventListener('pageshow', reset);
window.addEventListener('pagehide', reset);

// Fetch the alternate image only for pointer or keyboard users. Keep the
// cover visible until its replacement has decoded, even on a slow connection.
for (const tile of document.querySelectorAll('.tile:has(template)')) {
  function loadTitle() {
    const template = tile.querySelector('template');
    if (!template) return;
    const title = template.content.querySelector('img');
    template.replaceWith(title);
    title.decode().then(() => tile.classList.add('ready')).catch(() => title.remove());
  }
  tile.addEventListener('focus', loadTitle, { once: true });
  tile.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') loadTitle(); });
  if (matchMedia('(hover: hover)').matches && !navigator.connection?.saveData) {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        loadTitle();
      }
    });
    observer.observe(tile);
  }
}

const reader = document.querySelector('[data-manifest]');
if (reader) {
  // A hidden mobile reader has no layout box. Observe it in case the viewport widens.
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting || !reader.getClientRects().length) return;
    observer.disconnect();
    const base = reader.dataset.engine + '/scripts/';
    const files = ['inline-book.css', 'paper-sound.js', 'inline-foldout.js', 'inline-book.js'].map(file => base + file);
    if (location.protocol === 'file:') files.push('local.js');
    Promise.all(files.map(url => new Promise((resolve, reject) => {
      const css = url.endsWith('.css');
      const asset = document.createElement(css ? 'link' : 'script');
      asset.onload = resolve;
      asset.onerror = reject;
      if (css) {
        asset.rel = 'stylesheet';
        asset.href = url;
      } else {
        asset.src = url;
      }
      document.head.append(asset);
    }))).then(() => {
      window.PortfolioBook.mount(reader, {
        manifest: reader.dataset.manifest,
        title: reader.dataset.title,
        fitWidth: true,
        imageLimit: 8,
        cacheLimit: 7
      });
    }).catch(() => {
      reader.innerHTML = '<button type="button">重新加载画册</button>';
      reader.firstElementChild.onclick = () => location.reload();
    });
  }, { rootMargin: '640px 0px' });
  observer.observe(reader);
}
