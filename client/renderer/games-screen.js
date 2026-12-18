// The games screen: big pictures to choose from. The addresses and extra games are kept in the manage screen.
(function () {
  const byElementId = (id) => document.getElementById(id);
  const MESSAGES = { none: 'dit spel heeft nog geen adres: vul dat in bij games beheren', invalid: 'dat is geen geldig webadres (begin met https://)', name: 'geef het spel een naam en een geldig webadres' };
  let games = [];

  const make = (tag, props) => Object.assign(document.createElement(tag), props);

  // The known games come with a picture; a game that was added gets its first letter.
  function art(game) {
    const letter = () => make('div', { className: 'art empty', textContent: game.name.slice(0, 1).toUpperCase() });
    if (game.custom) return letter();
    const image = make('img', { className: 'art', src: `games/${game.id}.jpg`, alt: '' });
    image.addEventListener('error', () => image.replaceWith(letter()));
    return image;
  }

  function card(game) {
    const button = make('button', { className: 'game-card', type: 'button', disabled: !game.url, ariaLabel: `Speel ${game.name}` });
    const caption = make('div', { className: 'caption' });
    caption.append(make('h3', { textContent: game.name }), make('span', { className: 'play', textContent: game.url ? 'speel' : 'nog geen adres' }));
    button.append(art(game), caption);
    button.addEventListener('click', async () => {
      byElementId('gamesMessage').textContent = MESSAGES[await window.orbit.openGame(game.id)] || '';
    });
    return button;
  }

  function row(game) {
    const root = make('div', { className: 'manage-row' });
    const input = make('input', { type: 'url', value: game.url, placeholder: 'https://…', ariaLabel: `Adres van ${game.name}`, spellcheck: false });
    const save = make('button', { className: 'button secondary small', type: 'button', textContent: 'bewaar' });
    const remove = make('button', { className: 'button secondary small', type: 'button', textContent: 'weg', hidden: !game.custom });
    const saveAddress = async () => {
      const next = await window.orbit.setGameUrl(game.id, input.value);
      if (!next) { byElementId('gameManageMessage').textContent = MESSAGES.invalid; return; }
      games = next;
      byElementId('gameManageMessage').textContent = `${game.name}: bewaard`;
      renderManage();
    };
    save.addEventListener('click', saveAddress);
    input.addEventListener('keydown', (event) => { if (event.key === 'Enter') saveAddress(); });
    remove.addEventListener('click', async () => {
      games = (await window.orbit.removeGame(game.id)) || games;
      renderManage();
    });
    root.append(make('div', { className: 'name', textContent: game.name }), input, save, remove);
    return root;
  }

  function renderManage() {
    byElementId('gameRows').replaceChildren(...games.map(row));
  }

  byElementId('gameAddButton').addEventListener('click', async () => {
    const next = await window.orbit.addGame(byElementId('gameAddName').value, byElementId('gameAddUrl').value);
    byElementId('gameManageMessage').textContent = next ? '' : MESSAGES.name;
    if (!next) return;
    games = next;
    byElementId('gameAddName').value = '';
    byElementId('gameAddUrl').value = '';
    renderManage();
  });

  window.gamesScreen = {
    async show() {
      games = await window.orbit.games();
      byElementId('gamesMessage').textContent = '';
      byElementId('gameCards').replaceChildren(...games.map(card));
    },
    async showManage() {
      games = await window.orbit.games();
      byElementId('gameManageMessage').textContent = '';
      renderManage();
    }
  };
})();
