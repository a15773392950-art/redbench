// Classic scripts can be read from the current folder when a browser blocks
// fetch(), module imports and WebGL uploads of file: images.
if (location.protocol === 'file:') {
  window.PortfolioLocal = {
    read(file) {
      const url = new URL(file, document.baseURI);
      url.search = '';
      url.pathname += '.local.js';
      return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.onload = () => { resolve(script.payload); script.remove(); };
        script.onerror = () => { reject(new Error('Cannot open ' + url.pathname)); script.remove(); };
        script.src = url.href;
        document.head.append(script);
      });
    },
    async bytes(file) {
      const binary = atob(await this.read(file));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes.buffer;
    },
    async image(url) {
      return 'data:image/webp;base64,' + await this.read(url);
    }
  };
}
