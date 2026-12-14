// The photos a guest puts on the TV. The guest browses on their phone; here they can only be closed.
window.photoViewer = (() => {
  const stage = document.getElementById('stage');
  const root = document.createElement('section');
  root.id = 'photoViewer';
  root.setAttribute('aria-label', 'Foto\'s');
  root.hidden = true;
  // Only fixed text in here; names are added with textContent.
  root.innerHTML = `
    <img id="photoShown" alt="">
    <button class="button secondary small" type="button" id="photoClose">sluit</button>
    <div id="photoCaption" role="status"><b id="photoBy"></b><span id="photoCount"></span></div>
    <div id="photoStrip" aria-hidden="true"></div>`;
  stage.append(root);
  const find = (id) => root.querySelector(`#${id}`);
  let shownPhotos = '';

  const viewer = {
    isOpen: false,
    // Set by the app.
    onClose: null,
    show({ by, photos, index }) {
      viewer.isOpen = true;
      root.hidden = false;
      find('photoShown').src = photos[index];
      find('photoShown').alt = `Foto ${index + 1} van ${photos.length}`;
      find('photoBy').textContent = `foto's van ${by}`;
      find('photoCount').textContent = `${index + 1} van ${photos.length} · blader op je telefoon`;
      const key = `${photos.length} ${photos.at(-1).slice(-60)}`;
      if (key !== shownPhotos) {
        shownPhotos = key;
        find('photoStrip').replaceChildren(...photos.map((photo) => Object.assign(document.createElement('img'), { src: photo, alt: '' })));
      }
      [...find('photoStrip').children].forEach((thumb, i) => thumb.classList.toggle('current', i === index));
    },
    hide() {
      viewer.isOpen = false;
      root.hidden = true;
      shownPhotos = '';
      find('photoShown').removeAttribute('src');
      find('photoStrip').replaceChildren();
    },
    close() {
      if (!viewer.isOpen) return;
      viewer.hide();
      viewer.onClose?.();
    }
  };

  find('photoClose').addEventListener('click', viewer.close);
  // Before the app's own shortcuts: they would work on what is hidden behind the photos.
  addEventListener('keydown', (event) => {
    if (!viewer.isOpen || event.key !== 'Escape') return;
    event.stopImmediatePropagation();
    viewer.close();
  }, true);

  return viewer;
})();
