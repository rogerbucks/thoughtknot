// Made-up tables that link to each other: suppliers in countries, products, and the quotes between them.
exports.trade = () => {
  const S = __store.items,
    t = (id, name, cols) =>
      (S[id] = { topic: 't1', kind: 'term', ref: 'T9', name, status: 'not checked', table: { hcol: true, cols } }),
    r = (id, parent, at, cells, status) =>
      (S[id] = {
        topic: 't1',
        kind: 'term',
        ref: 'T8',
        name: String(cells.c1),
        status: status || 'not checked',
        parent,
        at,
        cells,
      });
  t('cou', 'Countries', [
    { id: 'c1', label: 'Name', type: 'text' },
    { id: 'c2', label: 'Region', type: 'text' },
  ]);
  r('n1', 'cou', 0, { c1: 'Norland', c2: 'North' });
  r('n2', 'cou', 1, { c1: 'Sudland', c2: 'South' });
  t('sup', 'Suppliers', [
    { id: 'c1', label: 'Name', type: 'text' },
    { id: 'c2', label: 'Fee', type: 'number' },
    { id: 'c3', label: 'Country', type: 'item', to: 'cou' },
  ]);
  r('s1', 'sup', 0, { c1: 'Acme', c2: 100, c3: ['n1'] }, 'my link');
  r('s2', 'sup', 1, { c1: 'Birch', c2: 80, c3: ['n2'] });
  r('s3', 'sup', 2, { c1: 'Cole', c2: 60, c3: ['n2'] });
  r('s4', 'sup', 3, { c1: 'Dorn' });
  t('pro', 'Products', [{ id: 'c1', label: 'Name', type: 'text' }]);
  r('p1', 'pro', 0, { c1: 'Steel' });
  r('p2', 'pro', 1, { c1: 'Copper' });
  t('quo', 'Quotes', [
    { id: 'c1', label: 'Supplier', type: 'item', to: 'sup' },
    { id: 'c2', label: 'Product', type: 'item', to: 'pro' },
    { id: 'c3', label: 'Price', type: 'number' },
    { id: 'c4', label: 'Given', type: 'date' },
  ]);
  r('q1', 'quo', 0, { c1: ['s1'], c2: ['p1'], c3: 40, c4: '2027-01-10' }, 'my link');
  r('q2', 'quo', 1, { c1: ['s1'], c2: ['p2'], c3: 70, c4: '2027-02-11' }, 'my link');
  r('q3', 'quo', 2, { c1: ['s2'], c2: ['p1'], c3: 55, c4: '2027-04-02' });
  r('q4', 'quo', 3, { c1: ['s2'], c2: ['p2'], c3: 45 });
  r('q5', 'quo', 4, { c1: ['s1'], c2: ['p1'], c3: 41, c4: '2027-05-20' }, 'my link');
  r('q6', 'quo', 5, { c2: ['p2'], c3: 30, c4: '2027-05-21' });
  S.std = { topic: 't1', kind: 'standard', ref: 'S9', name: 'Fair trade code', status: 'not checked' };
  (__store.relations = __store.relations || {}).rel9 = { topic: 't1', from: 's1', to: 'std', label: 'supports' };
  __emit('items');
  __emit('relations');
};
