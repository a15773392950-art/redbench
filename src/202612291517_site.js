// Local files need explicit filenames. HTTP links stay clean even without JavaScript.
if (location.protocol === 'file:') {
  for (const link of document.querySelectorAll('a[data-nav], .places a, a.tile')) {
    const route = link.getAttribute('href');
    link.href = route === './' ? 'index.html' : route + '/index.html';
  }
}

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

const gallery = document.querySelector('.info-gallery');
if (gallery) {
  const viewer = document.querySelector('.info-viewer');
  gallery.addEventListener('click', event => {
    const thumb = event.target.closest('button')?.querySelector('img');
    if (!thumb) return;
    // Show the cached thumbnail immediately. A late load can only replace its
    // own thumbnail, even if the viewer was closed and reopened meanwhile.
    const preview = new Image();
    preview.decoding = 'sync';
    preview.alt = thumb.alt;
    preview.src = thumb.currentSrc || thumb.src;
    viewer.querySelector('img')?.remove();
    viewer.append(preview);
    viewer.showModal();
    const full = new Image();
    full.alt = thumb.alt;
    full.decoding = 'sync';
    full.src = thumb.src;
    full.decode().then(() => preview.replaceWith(full)).catch(() => {
      // Keep the preview available if the larger file is unavailable.
    });
  });
  viewer.addEventListener('click', () => viewer.close());
  viewer.addEventListener('close', () => {
    if (!viewer.open) viewer.querySelector('img')?.remove();
  });
}

const reader = document.querySelector('[data-manifest]');
if (reader) {
  const rootMargin = navigator.connection?.saveData ? '350px 0px' : '1200px 0px';
  // A hidden mobile reader has no layout box. Observe it in case the viewport widens.
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting || !reader.getClientRects().length) return;
    observer.disconnect();
    const base = reader.dataset.engine + '/scripts/';
    const files = ['inline-book.css', 'paper-sound.js', 'inline-foldout.js', 'inline-book.js'].map(file => base + file);
    const offline = location.protocol === 'file:';
    if (offline) files.push('local.js');
    else {
      const preload = document.createElement('link');
      preload.rel = 'preload';
      preload.as = 'image';
      preload.fetchPriority = 'high';
      preload.href = reader.dataset.firstPage;
      document.head.append(preload);
    }
    // Start the manifest alongside the scripts, preserving the file: loader.
    const initialManifest = offline ? null :
      fetch(reader.dataset.manifest).then(response => response.ok ? response.json() : null).catch(() => null);
    const scripts = files.map(url => new Promise((resolve, reject) => {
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
    }));
    Promise.all([initialManifest, ...scripts]).then(([data]) => {
      window.PortfolioBook.mount(reader, {
        manifest: reader.dataset.manifest,
        initialManifest: data,
        rootMargin,
        title: reader.dataset.title,
        fitWidth: true,
        imageLimit: 8,
        cacheLimit: 7
      });
    }).catch(() => {
      reader.innerHTML = '<button type="button">重新加载画册</button>';
      reader.firstElementChild.onclick = () => location.reload();
    });
  }, { rootMargin });
  observer.observe(reader);
}
