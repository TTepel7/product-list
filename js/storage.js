'use strict';

const STORAGE_KEY = 'shopping-list-v1';

function initialState() {
  return {
    catalog: structuredClone(DEFAULT_CATALOG), draft: [], shopping: [], history: [],
    favorites: [], counts: {}, theme: 'auto', grouped: false, hideDone: false, mode: 'build', catalogVersion: 2
  };
}

function loadState() {
  const defaults = initialState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.catalog) || !Array.isArray(saved.draft) || !Array.isArray(saved.shopping)) {
      throw new Error('Invalid state');
    }
    if (!saved.catalogVersion) {
      const names = new Set(DEFAULT_CATALOG.flatMap(c => c.products.map(p => p.name.toLowerCase())));
      const custom = saved.catalog.map(category => ({
        ...category,
        products: category.products.filter(product => !/^product-\d+-\d+$/.test(product.id) &&
          !names.has(product.name.trim().toLowerCase()))
      })).filter(category => !/^category-\d+$/.test(category.id) || category.products.length);
      for (const category of custom) {
        const match = defaults.catalog.find(entry => entry.name === category.name);
        if (match) match.products.push(...category.products);
        else defaults.catalog.push(category);
      }
      saved.catalog = defaults.catalog;
      saved.catalogVersion = defaults.catalogVersion;
    }
    for (const item of saved.draft) {
      if (item.unit === 'шт.' && Number(item.amount) > 10) item.amount = '10';
    }
    return { ...defaults, ...saved };
  } catch {
    document.querySelector('#storage-warning').hidden = false;
    return defaults;
  }
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    document.querySelector('#storage-warning').hidden = true;
  } catch {
    document.querySelector('#storage-warning').hidden = false;
  }
}
