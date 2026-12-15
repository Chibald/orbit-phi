// Look through the shared facts: what is stored about an artist or song.
(function () {
  const TYPE_MS = 300;
  const byId = (id) => document.getElementById(id);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  let timer = null, asked = 0;

  function factRow(fact) {
    const row = element('li', 'fact-row');
    const remove = element('button', 'button secondary small', 'weg');
    remove.type = 'button';
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      if (await window.orbit.factsHide(fact.id)) row.remove();
      else remove.disabled = false;
    });
    row.append(element('small', 'fact-kind', (window.factKinds[fact.kind] || window.factKinds.bio)[0]), element('span', 'fact-body', fact.text), remove);
    return row;
  }

  function subjectBlock(subject) {
    const block = element('section', 'fact-subject');
    block.append(element('h3', '', subject.title ? `${subject.artist} · ${subject.title}` : subject.artist));
    if (subject.bio) block.append(element('p', 'fact-bio', subject.bio));
    const list = element('ul', '');
    list.append(...subject.facts.map(factRow));
    block.append(list);
    if (!subject.bio && !subject.facts.length) block.append(element('p', 'hint', 'Niets gevonden op Wikipedia.'));
    return block;
  }

  async function search() {
    const turn = ++asked;
    byId('factsStatus').textContent = 'zoeken…';
    const answer = await window.orbit.factsSearch(byId('factsQuery').value).catch(() => null);
    if (turn !== asked) return; // a later search is on its way
    const subjects = answer?.subjects || [];
    byId('factsStatus').textContent = !answer ? 'De database is niet bereikbaar.' : subjects.length ? '' : 'Niets in de database.';
    byId('factsResults').replaceChildren(...subjects.map(subjectBlock));
  }

  byId('factsQuery').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, TYPE_MS);
  });

  window.factsBrowser = {
    show() {
      search();
      setTimeout(() => byId('factsQuery').focus(), 0);
    }
  };
})();
