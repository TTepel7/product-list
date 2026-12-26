'use strict';

const $ = selector => document.querySelector(selector);
const state = loadState();
const dialog = $('#dialog');
const search = $('#search');
const opened = new Set();
const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const norm = value => value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е').replace(/\s+/g, ' ');
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);

const paths = {
  bag: '<path d="M5 8h14l2 13H3L5 8Z"/><path d="M9 10V6a3 3 0 0 1 6 0v4"/>',
  history: '<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9 3-.7 2.4-2 .9L4 5.7 2 9l1.8 1.8v2.4L2 15l2 3.3 2.3-.6 2 .9L9 21h6l.7-2.4 2-.9 2.3.6 2-3.3-1.8-1.8v-2.4L22 9l-2-3.3-2.3.6-2-.9L15 3Z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  cart: '<path d="M2 4h3l3 11h11l3-8H6"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>',
  edit: '<path d="m13 6 5 5M4 20l5-.8L20 8l-4-4L5 15Z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });

const button = (action, label, options = {}) => {
  const { id = '', cls = '', glyph = '', only = false, disabled = false, pressed } = options;
  return '<button type="button" class="' + cls + '" data-action="' + action + '" data-id="' + esc(id) + '"' +
    (only ? ' aria-label="' + esc(label) + '" title="' + esc(label) + '"' : '') +
    (disabled ? ' disabled' : '') + (pressed === undefined ? '' : ' aria-pressed="' + pressed + '"') +
    '>' + (glyph ? icon(glyph) : '') + (only ? '' : esc(label)) + '</button>';
};
const iconButton = (action, label, glyph, id, cls = 'icon-button', pressed) =>
  button(action, label, { id, glyph, cls, only: true, pressed });

const categories = () => state.catalog;
const products = () => categories().flatMap(c => c.products.map(p => ({ ...p, categoryId: c.id })));
const findProduct = name => products().find(p => norm(p.name) === norm(name));
const categoryName = id => categories().find(c => c.id === id)?.name || 'Прочее';
const photoIds = new Map(DEFAULT_CATALOG.flatMap(c => c.products.map(p => [norm(p.name), p.id])));
function productPhoto(item) {
  const match = (item.productId || item.id || '').match(/^grocery-(\d+)$/) ||
    photoIds.get(norm(item.name))?.match(/^grocery-(\d+)$/);
  const index = Number(match?.[1]);
  if (!Number.isInteger(index) || index < 0 || index >= 25) {
    return '<span class="tile-photo fallback" aria-hidden="true">' + icon('bag') + '</span>';
  }
  return '<span class="tile-photo" aria-hidden="true" style="background-position:' +
    (index % 5 * 25) + '% ' + (Math.floor(index / 5) * 25) + '%"></span>';
}
const quantity = item => [item.amount, item.unit].filter(Boolean).join(' ');
const detailsText = item => [quantity(item), item.comment].filter(Boolean).join('  ·  ');
const itemText = item => '<span class="item-copy">' + esc(item.name) +
  (detailsText(item) ? '<small>' + esc(detailsText(item)) + '</small>' : '') + '</span>';

let toastTimer;
let draftOpen = !matchMedia('(max-width: 759px)').matches;
let installer;
let waitingWorker;
let updating = false;

function toast(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 3200);
}

function commit() {
  saveState(state);
  render();
}

function renderCatalog() {
  const list = products();
  const term = norm(search.value);
  const favorite = list.filter(p => state.favorites.includes(p.id));
  const frequent = list.filter(p => Object.hasOwn(state.counts, p.id) && state.counts[p.id] > 0)
    .sort((a, b) => state.counts[b.id] - state.counts[a.id]).slice(0, 10);
  const groups = [
    { id: 'favorites', name: 'Избранное', products: favorite },
    { id: 'frequent', name: 'Часто покупаемые', products: frequent },
    ...categories()
  ];
  const selected = new Map(state.draft.map(p => [norm(p.name), p]));
  $('#categories').innerHTML = groups.map(group => {
    if (term && ['favorites', 'frequent'].includes(group.id)) return '';
    const items = group.products.filter(p => norm(p.name).includes(term));
    if (term && !items.length) return '';
    const rows = items.map(p => {
      const item = selected.get(norm(p.name));
      const active = Boolean(item);
      const starred = state.favorites.includes(p.id);
      const amount = Math.max(1, Math.round(Number(item?.amount?.replace(',', '.')) || 1));
      const max = 10;
      return '<div class="tile-wrap' + (active ? ' has-slider' : '') + '"><button class="product tile' + (active ? ' selected' : '') +
        '" data-action="pick" data-id="' + esc(p.id) + '" aria-pressed="' + active + '">' +
        '<span class="tile-check" aria-hidden="true">' + (active ? icon('check') : '') + '</span>' +
        productPhoto(p) + '<span class="tile-name">' +
        esc(p.name) + '</span></button>' +
        iconButton('favorite', starred ? 'Убрать из избранного' : 'В избранное', 'star', p.id,
          'icon-button favorite tile-favorite' + (starred ? ' active' : ''), starred) +
        (item ? '<label class="quantity-slider"><span>Количество <output>' + esc(quantity(item) || '1 шт.') +
          '</output></span><input type="range" min="1" max="' + max + '" value="' + Math.min(max, amount) +
          '" aria-label="Количество: ' + esc(p.name) + '" data-quantity-id="' + esc(item.id) + '"></label>' : '') + '</div>';
    }).join('');
    return '<details data-group="' + esc(group.id) + '"' + (term || opened.has(group.id) ? ' open' : '') +
      '><summary>' +
      esc(group.name) + '<small>' + items.length + '</small>' + icon('chevron') +
      '</summary><div class="products">' + (rows || '<p class="card">Пока пусто.</p>') + '</div></details>';
  }).join('') || '<p class="card">Товары не найдены.</p>';
}

function renderDraft() {
  const rows = state.draft.map(item => '<div class="row">' +
    itemText(item) +
    iconButton('draft-remove', 'Удалить ' + item.name, 'close', item.id) + '</div>').join('');
  const disabled = !state.draft.length;
  $('#draft').innerHTML = '<details id="draft-panel"' + (draftOpen ? ' open' : '') +
    '><summary class="draft-toggle">Выбранные товары <span class="badge">' + state.draft.length +
    '</span>' + icon('chevron') + '</summary><div class="draft-body">' +
    (rows ? '<div class="stack draft-rows">' + rows + '</div>' : '<p>Здесь появятся товары из каталога.</p>') +
    '<div class="actions">' + button('copy', 'Скопировать список', { disabled, glyph: 'copy' }) +
    button('transfer', 'Перейти к покупкам', { disabled, cls: 'primary' }) +
    button('clear-draft', 'Очистить', { disabled, cls: 'link-button danger' }) + '</div></div></details>';
}

function shoppingRows(items) {
  const groups = new Map();
  for (const item of items) {
    const key = state.grouped ? categoryName(item.categoryId) : '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups].map(([name, members]) => (name ? '<h3 class="group-title">' + esc(name) + '</h3>' : '') +
    '<div class="shopping-tiles">' + members.map(item =>
      '<div class="tile-wrap shopping-tile"><button type="button" class="tile check-row' + (item.done ? ' done selected' : '') +
      '" data-action="toggle-done" data-id="' + esc(item.id) + '" aria-pressed="' + Boolean(item.done) +
      '"><span class="tile-check" aria-hidden="true">' + (item.done ? icon('check') : '') + '</span>' +
      productPhoto(item) + itemText(item) + '</button>' +
      '<div class="tile-tools">' +
      iconButton('shop-remove', 'Удалить ' + item.name, 'close', item.id) + '</div></div>'
    ).join('') + '</div>').join('');
}

function renderShopping() {
  const total = state.shopping.length;
  const done = state.shopping.filter(item => item.done);
  const pending = state.shopping.filter(item => !item.done);
  $('#shop-content').innerHTML = '<div class="shop-layout"><div class="card"><div class="section-head">' +
    '<h2>Список покупок</h2><span class="badge">' + total + '</span></div>' +
    '<div class="actions">' + button('paste', 'Импорт из текста') +
    '</div></div>' +
    (total ? '<div class="card"><strong id="progress-label">' + done.length + ' из ' + total + ' куплено</strong>' +
      '<progress aria-labelledby="progress-label" value="' + done.length + '" max="' + total + '"></progress>' +
      '<div class="filters"><label><input id="grouped" type="checkbox"' + (state.grouped ? ' checked' : '') +
      '> По категориям</label><label><input id="hideDone" type="checkbox"' + (state.hideDone ? ' checked' : '') +
      '> Скрыть купленные</label></div>' +
      (!pending.length ? '<p class="card success" role="status">Все покупки сделаны!</p>' : '') +
      shoppingRows(pending) +
      (done.length && !state.hideDone ? '<h2 class="group-title">Куплено</h2>' + shoppingRows(done) : '') +
      '<div class="actions">' + button('finish', 'Завершить покупки', { cls: 'primary' }) +
      button('reset-checks', 'Сбросить отметки', { disabled: !done.length }) + '</div></div>' :
      '<p class="card">Список пуст. Вставьте текст или перенесите список из каталога.</p>') + '</div>';
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  const dark = state.theme === 'dark' || (state.theme === 'auto' && darkMedia.matches);
  $('meta[name="theme-color"]').content = dark ? '#151d18' : '#f5f7f2';
}

const darkMedia = matchMedia('(prefers-color-scheme: dark)');
darkMedia.addEventListener('change', applyTheme);

function render() {
  const focused = document.activeElement;
  const marker = focused?.closest('[data-group]')?.dataset.group;
  const action = focused?.dataset.action;
  const id = focused?.dataset.id;
  const checkbox = ['grouped', 'hideDone'].includes(focused?.id) ? focused.id : null;
  const scroll = $('.draft-rows')?.scrollTop || 0;
  applyTheme();
  $('#build').hidden = state.mode !== 'build';
  $('#shop').hidden = state.mode !== 'shop';
  document.querySelectorAll('nav button').forEach(node => {
    if (node.dataset.action === state.mode) node.setAttribute('aria-current', 'page');
    else node.removeAttribute('aria-current');
  });
  renderCatalog();
  renderDraft();
  renderShopping();
  const draftRows = $('.draft-rows');
  if (draftRows) draftRows.scrollTop = scroll;
  if (!focused?.isConnected && !dialog.open) {
    const scope = marker ? [...document.querySelectorAll('[data-group]')].find(el => el.dataset.group === marker) : $('main');
    const target = checkbox ? document.getElementById(checkbox) : [...(scope?.querySelectorAll('[data-action]') || [])]
      .find(node => node.dataset.action === action && node.dataset.id === id);
    target?.focus({ preventScroll: true });
  }
}

function showDialog(title, html) {
  dialog.innerHTML = '<div class="section-head"><h2 id="dialog-title">' + esc(title) + '</h2>' +
    iconButton('close-dialog', 'Закрыть', 'close') + '</div>' + html;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('[data-focus]')?.focus();
}

function form(fields, submit = 'Сохранить') {
  return '<form>' + fields + '<div class="actions"><button class="primary" type="submit">' + esc(submit) +
    '</button>' + button('close-dialog', 'Отмена') + '</div></form>';
}

function confirmAction(title, message, accept, callback) {
  showDialog(title, form('<p>' + esc(message) + '</p>', accept));
  onForm(() => { dialog.close(); callback(); });
}

function onForm(handler) {
  dialog.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    handler(Object.fromEntries(new FormData(event.currentTarget)));
  });
}

function addDraft(product) {
  const existing = state.draft.find(item => norm(item.name) === norm(product.name));
  if (existing) {
    state.draft = state.draft.filter(item => item.id !== existing.id);
    commit();
    return;
  }
  state.draft.push({ id: uid(), ...productFields(product), amount: '1', unit: 'шт.', comment: '' });
  const count = Object.hasOwn(state.counts, product.id) ? state.counts[product.id] : 0;
  Object.defineProperty(state.counts, product.id, { value: count + 1, writable: true, enumerable: true, configurable: true });
  commit();
  toast('Добавлено: ' + product.name);
}

function productFields(product) {
  return { name: product.name, categoryId: product.categoryId, productId: product.id };
}

function stripMarkers(line) {
  return line.replace(/^(?:(?:[-*+•·▪◦‣–—]+|\d+[.)]|\[(?:\s|x|х|✓)?\]|[☐☑☒✅✔✓▫▪🔲]\uFE0F?)\s*)+/iu, '').trim();
}

function parseLine(text) {
  const line = stripMarkers(text.trim());
  if (!line) return null;
  const separator = line.indexOf(';');
  const main = separator < 0 ? line : line.slice(0, separator);
  const explicitComment = separator < 0 ? '' : line.slice(separator + 1);
  const separated = main.match(/^(.*?)\s+[—–-]\s+(.+)$/u);
  let name = clean(separated?.[1] ?? main);
  let suffix = clean(separated?.[2]);
  let trailing = '';
  const parens = name.match(/^(.*?)\s+\(([^()]*)\)$/u);
  if (parens) {
    name = parens[1];
    trailing = parens[2];
  }
  if (!suffix) {
    const inline = name.match(/^(.+?)\s+((?:\d+(?:[.,/]\d+)?)(?:\s*(?:кг|г|гр|л|мл|шт|уп|пач|бут|бан|дюж)(?:\p{L}*)\.?)?)$/iu);
    if (inline) [, name, suffix] = inline;
  }
  const measurement = suffix.match(/^(\d+(?:[.,/]\d+)?(?:\s*[-–]\s*\d+(?:[.,/]\d+)?)?)\s*([\p{L}.]+)?(?:\s+(.*))?$/u);
  if (!name) return null;
  return {
    id: uid(), name, categoryId: findProduct(name)?.categoryId || '', done: false,
    amount: measurement?.[1] || '', unit: measurement?.[2] || '',
    comment: [measurement ? measurement[3] : suffix, trailing, explicitComment].map(clean).filter(Boolean).join(' · ')
  };
}

function exportText() {
  return state.draft.map(item =>
    [item.name, quantity(item)].filter(Boolean).join(' — ') + (item.comment ? '; ' + item.comment : '')
  ).join('\n');
}

async function copyList() {
  const text = exportText();
  try {
    await navigator.clipboard.writeText(text);
    toast('Список скопирован.');
  } catch {
    showDialog('Скопировать список', '<p>Выделите и скопируйте текст вручную.</p>' +
      '<textarea aria-label="Текст списка" rows="8" readonly data-focus>' + esc(text) + '</textarea>');
    dialog.querySelector('textarea').select();
  }
}

function changeMode(mode) {
  state.mode = mode;
  commit();
  window.scrollTo(0, 0);
}

function replaceShopping(items) {
  const replace = () => {
    if (dialog.open) dialog.close();
    state.shopping = items.map(item => ({ ...item, id: uid(), done: false }));
    state.hideDone = false;
    changeMode('shop');
  };
  if (state.shopping.length) {
    const allDone = state.shopping.every(item => item.done);
    confirmAction('Заменить текущий список?', allDone ?
      'Чтобы сохранить отмеченный список в истории, сначала завершите покупки.' :
      'В текущем списке остались некупленные товары. При замене список и отметки будут удалены.',
    'Заменить список', replace);
  } else replace();
}

function pasteList() {
  showDialog('Импорт из текста', form('<label>Список покупок<textarea name="text" rows="8" required data-focus ' +
    'placeholder="Молоко — 2 л&#10;Яблоки&#10;Хлеб; ржаной"></textarea></label>', 'Импортировать'));
  onForm(({ text }) => {
    const items = text.split(/\r\n?|\n/u).map(parseLine).filter(Boolean);
    if (!items.length) return toast('В списке нет товаров.');
    replaceShopping(items);
  });
}

const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
function showHistory() {
  showDialog('История покупок', state.history.length ? '<div class="dialog-list">' +
    state.history.map(entry => '<article><h3>' + esc(dateFormat.format(entry.date)) + '</h3><p>' +
      entry.items.filter(item => item.done).length + ' из ' + entry.items.length + ' куплено</p><p>' +
      entry.items.map(item => esc(item.name)).join(', ') + '</p>' +
      button('repeat', 'Повторить список', { id: entry.id, cls: 'link-button' }) + '</article>').join('') +
    '</div>' : '<p>Завершённые покупки появятся здесь.</p>');
}

function finishShopping() {
  const finish = () => {
    state.history.unshift({ id: uid(), date: Date.now(), items: state.shopping.map(item => ({ ...item })) });
    state.shopping = [];
    commit();
    toast('Покупки сохранены в истории.');
  };
  if (state.shopping.every(item => item.done)) finish();
  else confirmAction('Завершить покупки?', 'В списке остались некупленные товары. Список будет сохранён в истории со всеми отметками.',
    'Завершить', finish);
}

function downloadCatalog() {
  const blob = new Blob([JSON.stringify({ version: 1, catalog: categories() }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'shopping-catalog.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function validateCatalog(data) {
  if (data?.version !== 1 || !Array.isArray(data.catalog)) throw new Error('Invalid catalog');
  const ids = new Set();
  const categoryNames = new Set();
  const productNames = new Set();
  const validate = (record, names, limit) => {
    const { id, name } = record || {};
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,100}$/i.test(id) || ids.has(id) ||
      typeof name !== 'string' || !clean(name) || name.length > limit || names.has(norm(name))) {
      throw new Error('Invalid catalog entry');
    }
    ids.add(id);
    names.add(norm(name));
    return { id, name: clean(name) };
  };
  return data.catalog.map(category => {
    const record = validate(category, categoryNames, 100);
    if (!Array.isArray(category.products)) throw new Error('Invalid product list');
    return { ...record, icon: typeof category.icon === 'string' && category.icon.length <= 12 ? category.icon : '📦',
      products: category.products.map(product => validate(product, productNames, 160)) };
  });
}

async function importCatalog(file) {
  if (!file) return;
  try {
    if (file.size > 2000000) throw new Error('File too large');
    const catalog = validateCatalog(JSON.parse(await file.text()));
    confirmAction('Восстановить каталог?', 'Текущий каталог будет заменён содержимым файла.', 'Восстановить', () => {
      state.catalog = catalog;
      const available = new Set(products().map(p => p.id));
      state.favorites = state.favorites.filter(id => available.has(id));
      state.counts = Object.fromEntries(Object.entries(state.counts).filter(([id]) => available.has(id)));
      opened.clear();
      commit();
      toast('Каталог восстановлен.');
    });
  } catch {
    toast('Не удалось импортировать. Проверьте формат и размер файла JSON.');
  }
}

function showSettings() {
  showDialog('Настройки', '<div class="dialog-list"><label>Оформление<select id="theme">' +
    [['auto', 'Как в системе'], ['light', 'Светлая тема'], ['dark', 'Тёмная тема']]
      .map(([value, name]) => '<option value="' + value + '"' + (state.theme === value ? ' selected' : '') + '>' + name + '</option>').join('') +
    '</select></label><div><h3>Каталог</h3><div class="actions">' +
    button('export-catalog', 'Скачать JSON') + button('import-catalog', 'Загрузить JSON') +
    '<input id="catalog-file" type="file" accept=".json,application/json" hidden></div></div>' +
    '<div><h3>Установка</h3><div class="actions">' +
    (installer ? button('install', 'Установить приложение', { cls: 'primary' }) : '') +
    button('install-help', 'Инструкция по установке') + '</div></div>' +
    '<div>' + button('factory-reset', 'Сбросить приложение', { cls: 'danger' }) + '</div></div>');
}

const actions = {
  build: () => changeMode('build'),
  shop: () => changeMode('shop'),
  pick: id => addDraft(products().find(p => p.id === id)),
  favorite: id => {
    state.favorites = state.favorites.includes(id) ? state.favorites.filter(f => f !== id) : [...state.favorites, id];
    commit();
  },
  'draft-remove': id => { state.draft = state.draft.filter(item => item.id !== id); commit(); },
  'clear-draft': () => confirmAction('Очистить список?', 'Все выбранные позиции будут удалены.', 'Очистить', () => {
    state.draft = []; commit();
  }),
  copy: copyList,
  transfer: () => replaceShopping(state.draft),
  paste: pasteList,
  'shop-remove': id => { state.shopping = state.shopping.filter(item => item.id !== id); commit(); },
  'toggle-done': id => {
    const item = state.shopping.find(item => item.id === id);
    item.done = !item.done;
    commit();
  },
  'reset-checks': () => { state.shopping.forEach(item => { item.done = false; }); commit(); },
  finish: finishShopping,
  history: showHistory,
  repeat: id => replaceShopping(state.history.find(entry => entry.id === id).items),
  settings: showSettings,
  'close-dialog': () => dialog.close(),
  'export-catalog': downloadCatalog,
  'import-catalog': () => $('#catalog-file').click(),
  'factory-reset': () => confirmAction('Сбросить приложение?', 'Списки, история и изменения каталога будут удалены с этого устройства.', 'Сбросить', () => {
    Object.assign(state, initialState());
    opened.clear();
    search.value = '';
    draftOpen = !matchMedia('(max-width: 759px)').matches;
    changeMode('build');
    toast('Исходные настройки восстановлены.');
  }),
  'install-help': () => showDialog('Установка приложения', '<div class="stack">' +
    '<p><strong>iPhone и iPad</strong><br>Откройте приложение в Safari. Нажмите «Поделиться», затем «На экран Домой» и «Добавить».</p>' +
    '<p><strong>Android</strong><br>В Chrome откройте меню браузера и выберите «Установить приложение» или «Добавить на главный экран».</p>' +
    '<p><strong>Компьютер</strong><br>Нажмите значок установки в адресной строке Chrome или Edge либо выберите установку в меню браузера.</p></div>'),
  install: async () => {
    if (!installer) return;
    const prompt = installer;
    installer = null;
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === 'accepted') toast('Приложение установлено.');
    } catch { toast('Откройте меню браузера для установки.'); }
    if (dialog.open && $('#theme')) showSettings();
  },
  update: () => {
    if (!waitingWorker) return;
    updating = true;
    waitingWorker.postMessage('activate-update');
  }
};

document.addEventListener('click', event => {
  const trigger = event.target.closest('button[data-action]');
  if (trigger) actions[trigger.dataset.action]?.(trigger.dataset.id);
  const summary = event.target.closest('summary');
  const parent = summary?.parentElement;
  if (parent?.dataset.group && !norm(search.value)) {
    if (parent.open) opened.delete(parent.dataset.group);
    else opened.add(parent.dataset.group);
  }
  if (parent?.id === 'draft-panel') draftOpen = !parent.open;
});

document.addEventListener('change', event => {
  const { id, checked, value, files } = event.target;
  if (id === 'grouped' || id === 'hideDone') { state[id] = checked; commit(); }
  if (id === 'theme') { state.theme = value; commit(); }
  if (id === 'catalog-file') { importCatalog(files[0]); event.target.value = ''; }
});
search.addEventListener('input', renderCatalog);
$('#categories').addEventListener('input', event => {
  const slider = event.target;
  if (!slider.dataset.quantityId) return;
  const item = state.draft.find(record => record.id === slider.dataset.quantityId);
  if (!item) return;
  item.amount = slider.value;
  const label = quantity(item);
  slider.previousElementSibling.querySelector('output').textContent = label;
  slider.setAttribute('aria-valuetext', label);
  $('#categories').querySelectorAll('[data-quantity-id]').forEach(other => {
    if (other !== slider && other.dataset.quantityId === item.id) {
      other.value = slider.value;
      other.previousElementSibling.querySelector('output').textContent = label;
      other.setAttribute('aria-valuetext', label);
    }
  });
  saveState(state);
  renderDraft();
});

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installer = event;
  if (dialog.open && $('#theme')) showSettings();
});
window.addEventListener('appinstalled', () => {
  installer = null;
  if (dialog.open && $('#theme')) showSettings();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating) location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then(registration => {
    const offerUpdate = () => {
      waitingWorker = registration.waiting;
      $('#update').hidden = !waitingWorker;
    };
    offerUpdate();
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', offerUpdate);
    });
  }).catch(() => {
    toast('Офлайн-кэш недоступен. Откройте приложение по HTTPS или на localhost.');
  });
}

render();
