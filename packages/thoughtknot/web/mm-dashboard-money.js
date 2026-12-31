// The money lines of the dashboard: cash, spend, equity and contracts, as text that is ready to show.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmDashboardMoney', {
    cash: 'Cash ({month})',
    outflow: 'Outflow ({month})',
    windowEnd: 'Window End ({month})',
    crunchMo: '{count} crunch mo',
    ongoingSpendMo: 'Ongoing Spend (/mo)',
    oneOffSpend: 'One-Off Spend',
    netEquity: 'Net Equity',
    trackedAssets: 'Tracked Assets ({count})',
    contracts: 'Contracts',
    expiring: '{count} ({exp} expiring)',
  });

  const numVal = (r, keys) => Number(keys.map((k) => Number(r?.[k])).find(Number.isFinite) || 0);
  const fmtMoney = (val, cur) => {
    if (val == null || !Number.isFinite(Number(val))) return '—';
    return window.__TK_REGION__.region().money(val, cur || 'AUD', { whole: true });
  };

  function buildFinanceSnapshot({ derived, spendOngoing = [], spendOneOff = [], assets = [], contracts = [] }) {
    const plan = derived?.spend_plan;
    const dAssets = derived?.assets;
    const dContracts = derived?.contracts;
    const cur = plan?.currency || dAssets?.currency || dContracts?.currency || 'AUD';
    const rows = [];
    if (plan?.monthly_by_scenario) {
      const mbs = plan.monthly_by_scenario;
      const list = mbs[mbs.base ? 'base' : Object.keys(mbs)[0]] || [];
      const curr = list.find((m) => m.month === (plan.today_month || new Date().toISOString().slice(0, 7))) || list[0];
      const last = list.at(-1);
      const crunches = list.filter((m) => m.crunch).length;
      if (curr) {
        const ct = curr.closing_cash < 0 ? 'risk' : curr.crunch ? 'warn' : 'ok';
        const ot = curr.one_off > curr.ongoing ? 'warn' : 'brand';
        rows.push({
          label: say('cash', { month: curr.month }),
          value: fmtMoney(curr.closing_cash, cur),
          tone: ct,
          proofId: 'kpi-cash-floor',
        });
        rows.push({ label: say('outflow', { month: curr.month }), value: fmtMoney(curr.total_out, cur), tone: ot });
      }
      if (last && last !== curr) {
        const lt = last.closing_cash < 0 ? 'risk' : crunches ? 'warn' : 'ok';
        rows.push({
          label: say('windowEnd', { month: last.month }),
          value: fmtMoney(last.closing_cash, cur),
          tone: lt,
          note: crunches ? say('crunchMo', { count: crunches }) : '',
        });
      }
    } else {
      const ong = spendOngoing.reduce((a, r) => a + numVal(r, ['monthly_aud', 'monthly', 'amount']), 0);
      const one = spendOneOff.reduce((a, r) => a + numVal(r, ['amount_aud', 'amount', 'cost']), 0);
      rows.push({ label: say('ongoingSpendMo'), value: fmtMoney(ong, cur), tone: 'brand' });
      rows.push({ label: say('oneOffSpend'), value: fmtMoney(one, cur), tone: one > 0 ? 'warn' : 'ok' });
    }
    if (dAssets?.totals?.net_equity != null) {
      const net = dAssets.totals.net_equity;
      rows.push({
        label: say('netEquity'),
        value: fmtMoney(net, cur),
        tone: net >= 0 ? 'ok' : 'risk',
        proofId: 'kpi-net-equity',
      });
    } else {
      const sumA = assets.reduce((a, r) => a + numVal(r, ['value_aud', 'gross_value', 'value']), 0);
      rows.push({ label: say('trackedAssets', { count: assets.length }), value: fmtMoney(sumA, cur), tone: 'ok' });
    }
    const cItems = Array.isArray(dContracts?.items) ? dContracts.items : contracts;
    const exp = cItems.filter((c) => Boolean(c.expiring_soon)).length;
    rows.push({
      label: say('contracts'),
      value: exp ? say('expiring', { count: cItems.length, exp }) : window.__TK_REGION__.region().number(cItems.length),
      tone: exp ? 'warn' : 'brand',
    });
    return { currency: cur, hasDerived: Boolean(plan?.monthly_by_scenario || dAssets?.totals), rows };
  }

  window.__TK_DASHBOARD_MONEY__ = { buildFinanceSnapshot };
})();
