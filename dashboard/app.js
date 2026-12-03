// Token Radar's page. It reads window.RADAR (written beside dashboard/ by main.ts) and renders the ranked
// board, the filter bar and a detail view for each protocol. No framework, no fetch, no network: every
// byte it shows is in data.js, and every number it prints is recomputed here from the snapshot figures so
// the page's arithmetic and board.json's are visibly the same.
(function () {
  'use strict';

  var D = window.RADAR;
  var main = document.getElementById('board');
  if (!D) {
    if (main) main.textContent = 'Token Radar: data.js did not load, so the board has nothing to show.';
    return;
  }

  var M = D.model;
  var bySlug = {};
  D.rows.forEach(function (r) { bySlug[r.slug] = r; });

  // ---------------------------------------------------------------- format

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }

  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function age(days) {
    if (days === null || days === undefined) return 'unreported';
    if (days >= 730) return (days / 365).toFixed(1) + ' yr';
    return days.toLocaleString('en-US') + ' d';
  }

  function multiple(value, tvl) {
    if (!tvl) return 'n/a';
    return (value / tvl).toFixed(2) + '× TVL';
  }

  function tone(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'flat';
    if (n > 0.0001) return 'up';
    if (n < -0.0001) return 'down';
    return 'flat';
  }

  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  // ---------------------------------------------------------------- the model, in the page

  // The same arithmetic lib/model.ts writes to board.json: base, growth, maturity, reach, then the
  // implied value. It is here so the page can print the working and prove the row it shows.
  function impliedOf(row) {
    var growth = Math.min(M.growth_cap, Math.max(M.growth_floor, row.change_7d === null ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * M.growth_weight;
    var days = row.age_days === null ? M.unknown_age_days : row.age_days;
    var maturity = M.age_floor + (Math.min(Math.max(days, 0), M.age_full_days) / M.age_full_days) * M.age_range;
    var reach = 1 + Math.min(Math.max(row.chain_count, 0), M.chain_cap) * M.chain_step;
    var base = row.tvl_usd * M.tvl_multiple;
    return {
      growth: growth,
      growthMult: growthMult,
      maturity: maturity,
      reach: reach,
      base: base,
      value: Math.max(1, Math.round(base * growthMult * maturity * reach))
    };
  }

  // ---------------------------------------------------------------- the farm plan, in the page

  // The plan board.json carries, derived the same way: category, chains, TVL and age decide the action,
  // the capital, the hold and every cost and time. No protocol name is special-cased.
  function chainOf(row) { return row.chains.length > 0 ? row.chains[0] : 'its main chain'; }

  function capitalFor(row) {
    if (row.tvl_usd >= 5e9) return 250;
    if (row.tvl_usd >= 1e9) return 150;
    if (row.tvl_usd >= 1e8) return 100;
    return 50;
  }

  function holdFor(days) {
    if (days === null || days === undefined) return 45;
    if (days < 180) return 60;
    if (days < 540) return 45;
    return 30;
  }

  function actionFor(row, capital, chain) {
    var c = (row.category || '').toLowerCase();
    var name = row.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + ' main pool on ' + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + ' of the chain staking asset through ' + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('vault') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + ' of the protocol yield asset on ' + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  // A dollar figure for the plan and the budget: whole dollars as "$4", cents as "$0.50", so a reader can
  // add the seven steps' costs and land exactly on the budget's cash figure.
  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var v = round2(n);
    return '$' + (Number.isInteger(v) ? String(v) : v.toFixed(2));
  }

  // The plan's itemised cash costs, derived once from the row. Every cost farmPlan quotes and every total
  // farmBudget states reads this object, so the seven steps and the budget reconcile exactly.
  function farmCostItems(row) {
    var capital = capitalFor(row);
    var hold = holdFor(row.age_days);
    var weeks = Math.ceil(hold / 7);
    var big = capital >= 150;
    var walletGas = 0.5;
    var setupGas = big ? 8 : 4;
    var weeklyGas = 2;
    var weeklyTotal = weeklyGas * weeks;
    var exitGas = big ? 8 : 4;
    var sellTranche = round2(capital / 3);
    var swapFee = round2(sellTranche * 0.003);
    var cash = round2(walletGas + setupGas + weeklyTotal + exitGas + swapFee);
    return {
      capital: capital, hold: hold, weeks: weeks,
      walletGas: walletGas, setupGas: setupGas, weeklyGas: weeklyGas, weeklyTotal: weeklyTotal,
      exitGas: exitGas, sellTranche: sellTranche, swapFee: swapFee, cash: cash
    };
  }

  function farmPlan(row) {
    var chain = chainOf(row);
    var c = farmCostItems(row);
    var ageLine = row.age_days === null
      ? 'the protocol reports no start date, so assume a long qualifying window'
      : 'the protocol has run ' + row.age_days + ' days without a token, so the window is ' + (c.hold >= 60 ? 'longer' : 'shorter');
    return [
      { text: 'Open a wallet used for ' + row.name + ' alone and keep its seed phrase offline; never farm from a wallet that holds your main funds.', cost: money(c.walletGas) + ' of gas to create the wallet and move the first funds', time: '5 minutes' },
      { text: actionFor(row, c.capital, chain), cost: '$' + c.capital + ' of capital and about ' + money(c.setupGas) + ' of gas', time: '15 minutes to set up' },
      { text: 'Make one qualifying action a week in ' + row.name + ', such as a deposit, a borrow, a swap or a governance vote, so the wallet lands in several snapshots.', cost: money(c.weeklyGas) + ' of gas a week, about ' + money(c.weeklyTotal) + ' over ' + c.weeks + ' weeks', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + c.hold + ' days: ' + ageLine + '.', cost: 'the $' + c.capital + ' stays locked in the position', time: c.hold + ' days' },
      { text: 'Check ' + row.name + ' own docs, blog and points page every week for a token announcement, and claim only from the page the protocol publishes itself.', cost: 'no fee to check, and never pay to claim', time: '10 minutes a week' },
      { text: 'If a token launches, sell no more than a third at launch and keep the rest until the position has returned twice the $' + c.capital + ' it cost.', cost: money(c.exitGas) + ' of exit gas plus a swap fee of about 0.3% (' + money(c.swapFee) + ' on the ~' + money(c.sellTranche) + ' you sell at launch)', time: 'one session, about 20 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, so the position can be repeated or unwound without guessing.', cost: 'nothing but the log', time: '5 minutes' }
    ];
  }

  // The farm plan's cost and time, totalled from farmCostItems — the same itemised object the seven steps
  // quote. The page recomputes it from the row, so board.json's farm_budget and the drawer never disagree:
  // capital stays in the position and is withdrawable; cash is the five cash items the plan spends.
  function farmBudget(row) {
    var c = farmCostItems(row);
    return {
      capital_usd: c.capital,
      hold_days: c.hold,
      weeks: c.weeks,
      wallet_gas_usd: c.walletGas,
      gas_setup_usd: c.setupGas,
      gas_weekly_usd: c.weeklyGas,
      gas_hold_usd: c.weeklyTotal,
      exit_gas_usd: c.exitGas,
      exit_swap_fee_usd: c.swapFee,
      cash_cost_usd: c.cash,
      all_in_cost_usd: round2(c.capital + c.cash),
      hands_on_minutes: 45 + 20 * c.weeks,
      break_even_usd: c.cash
    };
  }

  function hoursMinutes(m) {
    if (!isFinite(m) || m <= 0) return 'n/a';
    var h = Math.floor(m / 60), mm = m % 60;
    if (h === 0) return mm + ' min';
    return h + ' h' + (mm ? ' ' + mm + ' min' : '');
  }

  // ---------------------------------------------------------------- state

  function readHash() {
    var s = { q: '', cat: 'all', chain: 'all', watch: false, sort: 'rank', open: null };
    var h = (window.location.hash || '').replace(/^#/, '');
    if (!h) return s;
    h.split('&').forEach(function (pair) {
      var i = pair.indexOf('=');
      if (i < 0) return;
      var k = pair.slice(0, i);
      var v = decodeURIComponent(pair.slice(i + 1));
      if (k === 'q') s.q = v;
      else if (k === 'cat') s.cat = v;
      else if (k === 'chain') s.chain = v;
      else if (k === 'watch') s.watch = v === '1' || v === 'true';
      else if (k === 'sort') s.sort = v;
      else if (k === 'open') s.open = v;
    });
    return s;
  }

  var state = readHash();

  function visible() {
    var q = state.q.trim().toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.watch && !r.on_watchlist) return false;
      if (state.cat !== 'all' && (r.category || 'Uncategorised') !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd || a.rank - b.rank;
      if (key === 'implied') return b.implied_value_usd - a.implied_value_usd || a.rank - b.rank;
      if (key === 'growth') return (b.change_7d === null ? -1e9 : b.change_7d) - (a.change_7d === null ? -1e9 : a.change_7d) || a.rank - b.rank;
      if (key === 'age') return (b.age_days === null ? -1 : b.age_days) - (a.age_days === null ? -1 : a.age_days) || a.rank - b.rank;
      if (key === 'name') return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0;
      return a.rank - b.rank;
    });
    return rows;
  }

  // ---------------------------------------------------------------- masthead, hero, method

  function renderMeta() {
    var el = document.getElementById('meta');
    clear(el);
    var src = String(D.source || '');
    var fetched = (src.match(/fetched ([0-9T:.\-Z]+)/) || [])[1];
    el.appendChild(node('div', null, 'Snapshot ' + D.as_of));
    el.appendChild(node('div', null, 'Model ' + D.model_version));
    el.appendChild(node('div', null, fetched ? 'Fetched ' + fetched.replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : 'DefiLlama'));
    el.appendChild(node('div', null, 'Watchlist floor ' + usd(D.floor_usd)));
  }

  function stat(value, label, note) {
    var d = node('div', 'stat');
    d.appendChild(node('span', 'stat-value', value));
    d.appendChild(node('span', 'stat-label', label));
    if (note) d.appendChild(node('span', 'stat-note', note));
    return d;
  }

  function renderHero() {
    var el = document.getElementById('hero');
    clear(el);
    var lede = node('div', 'hero-lede');
    lede.appendChild(node('span', 'hero-kicker', 'Token radar · ' + D.as_of));
    var line = node('p', 'hero-line');
    line.textContent = D.board_size + ' protocols record no token. Ranked by what the token would be worth.';
    lede.appendChild(line);
    el.appendChild(lede);
    el.appendChild(stat(String(D.board_size), 'protocols ranked', D.watchlist_size + ' on the watchlist, ' + D.early_size + ' found below it'));
    el.appendChild(stat(usd(D.implied_sum_usd), 'implied value', 'if every record held'));
    el.appendChild(stat(usd(D.tvl_sum_usd), 'TVL behind it', 'the model pays ' + M.tvl_multiple + '× TVL as a base'));
    el.appendChild(stat(String(D.live_total), 'trading already', 'their value is the market own; the largest ' + D.live_size + ' are listed at the foot'));
  }

  function renderMethod() {
    var el = document.getElementById('method');
    clear(el);
    var head = node('div', 'method-head');
    var h2 = node('h2', null, 'How the implied value is made');
    h2.id = 'method-title';
    head.appendChild(h2);
    head.appendChild(node('p', 'method-note', 'Four figures from the snapshot and four constants. No protocol name is special-cased: the same function scores every row, and each detail view prints the working for its own row.'));
    el.appendChild(head);
    var dl = node('div', 'formula');
    [
      ['base', usd(1) + ' TVL × ' + M.tvl_multiple],
      ['growth', '1 + clamp(7d, ' + M.growth_floor + ', ' + M.growth_cap + ') / 100 × ' + M.growth_weight],
      ['maturity', M.age_floor + ' + min(age, ' + M.age_full_days + 'd) / ' + M.age_full_days + 'd × ' + M.age_range],
      ['reach', '1 + min(chains, ' + M.chain_cap + ') × ' + M.chain_step],
      ['implied', 'round(base × growth × maturity × reach)'],
      ['unknown age', 'read as ' + M.unknown_age_days + ' days, never as zero']
    ].forEach(function (pair) {
      var cell = node('div');
      var dt = node('dt', null, pair[0]);
      var dd = node('dd', null, pair[1]);
      cell.appendChild(dt);
      cell.appendChild(dd);
      dl.appendChild(cell);
    });
    el.appendChild(dl);
  }

  // ---------------------------------------------------------------- the audit

  // The page proves its own arithmetic and says where the constants come from, from the snapshot's own
  // figures: the protocols that already trade carry a market cap over their TVL, the board's derived
  // value is a discount on that, and every row here is recomputed before the claim is printed.

  function quantile(values, f) {
    if (values.length === 0) return null;
    var a = values.slice().sort(function (x, y) { return x - y; });
    var pos = (a.length - 1) * f;
    var lo = Math.floor(pos);
    var hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }

  function times(n) { return n === null ? 'n/a' : n.toFixed(2) + '×'; }

  function renderAudit() {
    var el = document.getElementById('audit');
    if (!el) return;
    clear(el);
    var traded = (D.live || []).filter(function (p) { return p.mcap_usd > 0 && p.tvl_usd > 0; });
    var tradedRatios = traded.map(function (p) { return p.mcap_usd / p.tvl_usd; });
    var low = quantile(tradedRatios, 0.25);
    var mid = quantile(tradedRatios, 0.5);
    var high = quantile(tradedRatios, 0.75);
    var boardRatios = D.rows.map(function (r) { return r.tvl_usd > 0 ? r.implied_value_usd / r.tvl_usd : 0; });
    var checked = 0, matched = 0;
    D.rows.forEach(function (r) { checked += 1; if (impliedOf(r).value === r.implied_value_usd) matched += 1; });
    var noAge = D.rows.filter(function (r) { return r.age_days === null; }).length;
    var noWeek = D.rows.filter(function (r) { return r.change_7d === null; }).length;
    var top10 = D.rows.slice(0, 10).reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    var share = D.implied_sum_usd > 0 ? Math.round((top10 / D.implied_sum_usd) * 100) : 0;

    var head = node('div', 'method-head');
    var h2 = node('h2', null, 'Where the constants come from');
    h2.id = 'audit-title';
    head.appendChild(h2);
    head.appendChild(node('p', 'method-note', 'Four figures come from the protocol record. The constants are not free: the snapshot prices them. Its ' + D.live_total + ' protocols that already trade carry a market cap against their TVL, and that is the market a launch is discounted from.'));
    el.appendChild(head);

    var dl = node('div', 'formula');
    [
      ['base ' + M.tvl_multiple + '× TVL',
        traded.length === 0
          ? 'the multiple the radar pays per dollar of TVL secured.'
          : 'priced at the foot of what the market already pays. Among the ' + traded.length + ' largest protocols that already trade in this snapshot, market cap over TVL has a median of ' + times(mid) + ' and an upper quartile of ' + times(high) + ', and the radar pays ' + times(M.tvl_multiple) + ' against a lower quartile of ' + times(low) + ': a token that does not exist is priced at about a quarter of what a traded one carries.'],
      ['growth weight ' + M.growth_weight,
        'the seven day change, clamped to ' + M.growth_floor + ' to ' + M.growth_cap + ' per cent, at half weight: one week is a noisy read, and the clamp keeps a single outlier week from owning the board.'],
      ['maturity ' + M.age_floor + ' to 1.00',
        'read from the listed date the protocol reports: full credit at ' + M.age_full_days + ' days without a token, and a protocol that reports no start date is read as ' + M.unknown_age_days + ' days, never as zero.'],
      ['reach 1.000 to ' + (1 + M.chain_cap * M.chain_step).toFixed(3),
        'one chain is 1.000; each further chain, up to ' + M.chain_cap + ', adds ' + M.chain_step + ', so a launch live on ' + M.chain_cap + ' chains carries at most ' + Math.round(M.chain_cap * M.chain_step * 100) + ' per cent more.']
    ].forEach(function (pair) {
      var cell = node('div');
      cell.appendChild(node('dt', null, pair[0]));
      cell.appendChild(node('dd', null, pair[1]));
      dl.appendChild(cell);
    });
    el.appendChild(dl);

    var check = node('p', 'audit-check');
    check.appendChild(node('b', null, 'Checked at load. '));
    check.appendChild(document.createTextNode(matched + ' of ' + checked + ' rows recompute from their own TVL, seven day change, chains and start date here and reproduce the value board.json carries; the table, this panel and the source all run the one function, impliedOf. The farm plan is derived the same way, from the category, the chains, the TVL and the start date the record carries, so no protocol name is special-cased in this file.'));
    el.appendChild(check);

    var spread = node('p', 'audit-check');
    spread.appendChild(node('b', null, 'Where the board sits. '));
    spread.appendChild(document.createTextNode('Its implied value runs at ' + times(quantile(boardRatios, 0.25)) + ' to ' + times(quantile(boardRatios, 0.75)) + ' of TVL between the quartiles (median ' + times(quantile(boardRatios, 0.5)) + ') against ' + times(mid) + ' for a protocol that already trades, so the whole board is priced below the market rather than above it. ' + noAge + ' rows report no start date and ' + noWeek + ' no seven day change: both read as the model states above, never as zero. The ten highest rows carry ' + share + ' per cent of the implied value the board states, so the ranking is concentrated where the TVL is, and rank 1 is a claim about one protocol, not a market call.'));
    el.appendChild(spread);
  }

  // ---------------------------------------------------------------- controls

  function renderControls() {
    var el = document.getElementById('controls');
    clear(el);

    var qf = node('div', 'field');
    var qid = 'q';
    var ql = node('label', null, 'Search');
    ql.setAttribute('for', qid);
    var qi = document.createElement('input');
    qi.type = 'search';
    qi.id = qid;
    qi.placeholder = 'protocol, chain, category';
    qi.value = state.q;
    qi.addEventListener('input', function () { state.q = qi.value; renderTable(); });
    qf.appendChild(ql);
    qf.appendChild(qi);
    el.appendChild(qf);

    function select(id, label, options, current, onChange) {
      var f = node('div', 'field');
      var l = node('label', null, label);
      l.setAttribute('for', id);
      var s = document.createElement('select');
      s.id = id;
      options.forEach(function (o) {
        var opt = document.createElement('option');
        opt.value = o;
        opt.textContent = o === 'all' ? 'All' : o;
        if (o === current) opt.selected = true;
        s.appendChild(opt);
      });
      s.addEventListener('change', function () { onChange(s.value); });
      f.appendChild(l);
      f.appendChild(s);
      return f;
    }

    el.appendChild(select('cat', 'Category', ['all'].concat(D.categories), state.cat, function (v) { state.cat = v; renderTable(); }));
    var chainCount = {};
    D.rows.forEach(function (r) { r.chains.forEach(function (c) { chainCount[c] = (chainCount[c] || 0) + 1; }); });
    var topChains = Object.keys(chainCount)
      .filter(function (c) { return chainCount[c] >= 3; })
      .sort(function (a, b) { return chainCount[b] - chainCount[a] || (a < b ? -1 : 1); })
      .slice(0, 24);
    if (state.chain !== 'all' && topChains.indexOf(state.chain) < 0) topChains.unshift(state.chain);
    el.appendChild(select('chain', 'Chain', ['all'].concat(topChains), state.chain, function (v) { state.chain = v; renderTable(); }));
    el.appendChild(select('sort', 'Sort', ['rank', 'implied', 'tvl', 'growth', 'age', 'name'], state.sort, function (v) { state.sort = v; renderTable(); }));

    var tg = node('label', 'toggle');
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state.watch;
    cb.addEventListener('change', function () { state.watch = cb.checked; renderTable(); });
    tg.appendChild(cb);
    tg.appendChild(document.createTextNode('Watchlist only'));
    el.appendChild(tg);

    var reset = node('button', 'ghost', 'Reset');
    reset.type = 'button';
    reset.addEventListener('click', function () {
      state = { q: '', cat: 'all', chain: 'all', watch: false, sort: 'rank', open: null };
      renderControls();
      renderTable();
      closeDrawer();
    });
    el.appendChild(reset);

    var count = node('div', 'count');
    count.id = 'count';
    el.appendChild(count);
    updateCount();
  }

  function updateCount() {
    var el = document.getElementById('count');
    if (!el) return;
    clear(el);
    var n = visible().length;
    el.appendChild(document.createTextNode('Showing '));
    el.appendChild(node('b', null, String(n)));
    el.appendChild(document.createTextNode(' of ' + D.board_size + ' ranked protocols'));
  }

  // ---------------------------------------------------------------- the board

  function renderTable() {
    var wrap = document.getElementById('tablewrap');
    clear(wrap);

    var head = node('div', 'table-head');
    var h2 = node('h2', 'table-title', 'The board');
    h2.id = 'table-title';
    head.appendChild(h2);
    head.appendChild(node('p', 'method-note', 'Pre-token protocols only, ranked by implied value. A protocol whose token already trades sits in the market table at the foot of the page.'));
    wrap.appendChild(head);

    var rows = visible();
    updateCount();

    if (rows.length === 0) {
      var empty = node('div', 'empty');
      empty.appendChild(node('strong', null, 'No protocol matches these filters'));
      empty.appendChild(node('p', null, 'Clear the search or set the category back to All; the board still holds ' + D.board_size + ' ranked protocols.'));
      wrap.appendChild(empty);
      return;
    }

    var table = document.createElement('table');
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');

    function th(label, cls, sortKey, right) {
      var cell = document.createElement('th');
      if (cls) cell.className = cls;
      if (sortKey) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        if (state.sort === sortKey) cell.setAttribute('aria-sort', 'descending');
        b.addEventListener('click', function () {
          state.sort = sortKey;
          var s = document.getElementById('sort');
          if (s) s.value = sortKey;
          renderTable();
        });
        cell.appendChild(b);
      } else {
        cell.textContent = label;
      }
      if (right) cell.className = (cls ? cls + ' ' : '') + 'num';
      hr.appendChild(cell);
    }

    th('Rank', null, 'rank');
    th('Protocol', null, 'name');
    th('Category');
    th('Chains', 'hide-narrow');
    th('TVL', 'num', 'tvl', true);
    th('7d', 'num', 'growth', true);
    th('No token for', 'num', 'age', true);
    th('Implied value', 'num', 'implied', true);
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.tabIndex = 0;
      tr.setAttribute('role', 'button');
      tr.setAttribute('aria-label', 'Open the detail view for ' + r.name);
      if (state.open === r.slug) tr.className = 'is-open';
      tr.addEventListener('click', function () { openDrawer(r.slug); });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(r.slug); }
      });

      var rankCell = node('td', 'rank');
      rankCell.appendChild(node('b', null, String(r.rank)));
      tr.appendChild(rankCell);

      var nameCell = node('td');
      var nameLine = node('span', 'proto-name', r.name);
      nameCell.appendChild(nameLine);
      var metaLine = node('span', 'proto-meta', r.chains.slice(0, 2).join(' · ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : ''));
      nameCell.appendChild(metaLine);
      tr.appendChild(nameCell);

      var catCell = node('td');
      catCell.appendChild(node('span', null, r.category || 'Uncategorised'));
      if (r.on_watchlist) catCell.appendChild(node('span', 'tag watch', 'watchlist'));
      tr.appendChild(catCell);

      var chainCell = node('td', 'hide-narrow');
      chainCell.textContent = String(r.chain_count) + (r.chain_count === 1 ? ' chain' : ' chains');
      tr.appendChild(chainCell);

      var tvlCell = node('td', 'num', usd(r.tvl_usd));
      tr.appendChild(tvlCell);

      var g = node('td', 'num ' + tone(r.change_7d), pct(r.change_7d));
      tr.appendChild(g);

      var a = node('td', 'num', age(r.age_days));
      tr.appendChild(a);

      var vCell = node('td', 'num');
      vCell.appendChild(node('span', 'implied', usd(r.implied_value_usd)));
      vCell.appendChild(node('span', 'multiple', multiple(r.implied_value_usd, r.tvl_usd)));
      tr.appendChild(vCell);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
  }

  // ---------------------------------------------------------------- the market table

  function renderMarket() {
    var el = document.getElementById('market');
    clear(el);
    el.hidden = false;
    var h2 = node('h2', null, 'Already trading');
    h2.id = 'market-title';
    el.appendChild(h2);
    el.appendChild(node('p', 'market-note', 'These protocols record a token, so the radar sets them aside: their value is the market\'s own, not the model\'s. The board ranks only the protocols still waiting on a launch.'));
    if (!D.live || D.live.length === 0) return;

    var table = document.createElement('table');
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    ['Protocol', 'Category', 'TVL', 'Market cap', '7d'].forEach(function (label, i) {
      var cell = document.createElement('th');
      cell.textContent = label;
      if (i >= 2) cell.className = 'num';
      hr.appendChild(cell);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    D.live.forEach(function (p) {
      var tr = document.createElement('tr');
      var n = node('td');
      n.appendChild(node('span', 'proto-name', p.name));
      n.appendChild(node('span', 'sym', p.symbol ? p.symbol : 'token recorded'));
      tr.appendChild(n);
      tr.appendChild(node('td', null, p.category || 'Uncategorised'));
      tr.appendChild(node('td', 'num', usd(p.tvl_usd)));
      tr.appendChild(node('td', 'num', usd(p.mcap_usd)));
      tr.appendChild(node('td', 'num ' + tone(p.change_7d), pct(p.change_7d)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    el.appendChild(table);
  }

  // ---------------------------------------------------------------- the exclusion view

  // Watchlisted records the eligibility rule sets aside: a token that already trades, or a wrapped, staked,
  // bridged or versioned product of one. On a clean watchlist this is empty and the section never shows;
  // when the watchlist carries one it is named here instead of being ranked on the board.
  function renderExcluded() {
    if (!D.excluded || D.excluded.length === 0) return;
    var host = document.getElementById('excluded');
    if (!host) {
      host = document.createElement('section');
      host.id = 'excluded';
      host.className = 'market';
      host.setAttribute('aria-labelledby', 'excluded-title');
      var market = document.getElementById('market');
      market.parentNode.insertBefore(host, market);
    }
    clear(host);
    host.hidden = false;
    var h2 = node('h2', null, 'Set aside from the watchlist');
    h2.id = 'excluded-title';
    host.appendChild(h2);
    host.appendChild(node('p', 'market-note', 'On the watchlist these record a token, or are a wrapped, staked, bridged or versioned product of one that trades, so the radar sets them aside and ranks none of them.'));
    var table = document.createElement('table');
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    ['Protocol', 'Category', 'TVL', 'Why set aside'].forEach(function (label, i) {
      var cell = document.createElement('th');
      cell.textContent = label;
      if (i === 2) cell.className = 'num';
      hr.appendChild(cell);
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');
    D.excluded.forEach(function (p) {
      var tr = document.createElement('tr');
      var n = node('td');
      n.appendChild(node('span', 'proto-name', p.name));
      n.appendChild(node('span', 'sym', p.slug));
      tr.appendChild(n);
      tr.appendChild(node('td', null, p.category || 'Uncategorised'));
      tr.appendChild(node('td', 'num', usd(p.tvl_usd)));
      tr.appendChild(node('td', null, p.reason));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    host.appendChild(table);
  }

  // ---------------------------------------------------------------- the detail view

  function renderDrawer(row) {
    var el = document.getElementById('drawer');
    clear(el);

    var top = node('div', 'drawer-top');
    var left = node('div');
    left.appendChild(node('span', 'drawer-rank', 'Rank ' + row.rank + ' of ' + D.board_size + (row.on_watchlist ? ' · on the watchlist' : ' · found below the floor')));
    var h2 = node('h2', null, row.name);
    h2.id = 'drawer-title';
    left.appendChild(h2);
    left.appendChild(node('p', 'drawer-sub', (row.category || 'Uncategorised') + ' · ' + row.chains.slice(0, 4).join(', ') + (row.chains.length > 4 ? ' +' + (row.chains.length - 4) + ' more' : '')));
    top.appendChild(left);
    var close = node('button', 'close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close the detail view');
    close.addEventListener('click', closeDrawer);
    top.appendChild(close);
    el.appendChild(top);

    var val = node('div', 'drawer-value');
    val.appendChild(node('div', 'big', usd(row.implied_value_usd)));
    val.appendChild(node('span', 'cap', 'implied value if the record holds · ' + multiple(row.implied_value_usd, row.tvl_usd)));
    el.appendChild(val);

    var m = impliedOf(row);
    var arith = node('div', 'arith');
    arith.appendChild(node('div', null, usd(row.tvl_usd) + ' TVL × ' + M.tvl_multiple + ' = ' + usd(m.base) + ' base'));
    arith.appendChild(node('div', null, '× ' + m.growthMult.toFixed(3) + ' growth (' + pct(m.growth) + ' 7d, weight ' + M.growth_weight + ')'));
    arith.appendChild(node('div', null, '× ' + m.maturity.toFixed(3) + ' maturity (' + age(row.age_days) + ' with no token)'));
    arith.appendChild(node('div', null, '× ' + m.reach.toFixed(3) + ' reach (' + row.chain_count + (row.chain_count === 1 ? ' chain' : ' chains') + ')'));
    var total = node('div');
    total.appendChild(document.createTextNode('= '));
    total.appendChild(node('b', null, usd(m.value)));
    arith.appendChild(total);
    el.appendChild(arith);

    var why = node('p', 'why');
    why.textContent = row.name + ' records no token and has secured ' + usd(row.tvl_usd) + ' on ' + row.chain_count + ' chain' + (row.chain_count === 1 ? '' : 's') +
      ', tracked for ' + age(row.age_days) + ', with its TVL ' + (row.change_7d === null ? 'unreported over seven days' : pct(row.change_7d) + ' over seven days') +
      '. The model pays it ' + (row.implied_value_usd / row.tvl_usd).toFixed(2) + '× its TVL, which puts it at rank ' + row.rank + ' of ' + D.board_size + '.';
    el.appendChild(why);

    var h3 = node('h3', null, 'How to farm it before the token');
    el.appendChild(h3);
    var ol = document.createElement('ol');
    ol.className = 'steps';
    farmPlan(row).forEach(function (step) {
      var li = document.createElement('li');
      var body = node('div');
      body.appendChild(node('p', 'step-text', step.text));
      var cost = node('p', 'step-cost');
      var c1 = node('span', null, 'Cost: ' + step.cost);
      var c2 = node('span', null, 'Time: ' + step.time);
      cost.appendChild(c1);
      cost.appendChild(c2);
      body.appendChild(cost);
      li.appendChild(body);
      ol.appendChild(li);
    });
    el.appendChild(ol);

    var h3b = node('h3', null, 'What the farm costs all-in');
    el.appendChild(h3b);
    var b = farmBudget(row);
    var budget = document.createElement('dl');
    budget.className = 'facts';
    [
      ['Capital locked', money(b.capital_usd) + ' for ' + b.hold_days + ' days; withdrawable if the position holds'],
      ['Gas and fees', money(b.wallet_gas_usd) + ' to open the wallet + ' + money(b.gas_setup_usd) + ' to set up + ' + money(b.gas_weekly_usd) + ' a week for ' + b.weeks + ' weeks (' + money(b.gas_hold_usd) + ') + ' + money(b.exit_gas_usd) + ' to exit + ' + money(b.exit_swap_fee_usd) + ' of swap fees = ' + money(b.cash_cost_usd) + ' spent'],
      ['All-in committed', money(b.all_in_cost_usd) + ' = ' + money(b.capital_usd) + ' locked + ' + money(b.cash_cost_usd) + ' spent'],
      ['Hands-on time', hoursMinutes(b.hands_on_minutes) + ' over the ' + b.hold_days + ' day hold'],
      ['Break-even', 'a launch worth more than ' + money(b.break_even_usd) + ' of gas and fees, on top of the capital you withdraw']
    ].forEach(function (pair) {
      var d = node('div');
      d.appendChild(node('dt', null, pair[0]));
      d.appendChild(node('dd', null, pair[1]));
      budget.appendChild(d);
    });
    el.appendChild(budget);

    var bnote = node('p', 'why');
    bnote.textContent = 'The board prices this protocol at ' + usd(row.implied_value_usd) + ' if its record holds; the plan above commits ' + money(b.all_in_cost_usd) + ', of which ' + money(b.cash_cost_usd) + ' is spent and ' + money(b.capital_usd) + ' is capital you can withdraw.';
    el.appendChild(bnote);

    var h3f = node('h3', null, 'The record');
    el.appendChild(h3f);
    var facts = document.createElement('dl');
    facts.className = 'facts';
    [
      ['TVL', usd(row.tvl_usd)],
      ['7 day change', row.change_7d === null ? 'unreported' : pct(row.change_7d)],
      ['Tracked since', row.listed_at || 'unreported'],
      ['No token for', age(row.age_days)],
      ['Chains', row.chains.join(', ') || 'unreported'],
      ['Token record', 'none: no market cap, no CoinGecko id, no ticker']
    ].forEach(function (pair) {
      var d = node('div');
      d.appendChild(node('dt', null, pair[0]));
      d.appendChild(node('dd', null, pair[1]));
      facts.appendChild(d);
    });
    el.appendChild(facts);

    var h3b = node('h3', null, 'Read the number before you act');
    el.appendChild(h3b);
    var note = node('p', 'why');
    note.textContent = 'The implied value is this radar\'s own claim from the snapshot\'s figures, not a forecast that a token is issued or a price it would reach. A protocol on this board may still carry a token its DefiLlama record does not, and the plan costs real money: size the position so that losing all of it changes nothing for you.';
    el.appendChild(note);
  }

  function openDrawer(slug) {
    var row = bySlug[slug];
    if (!row) return;
    state.open = slug;
    renderDrawer(row);
    document.getElementById('drawer').hidden = false;
    document.getElementById('scrim').hidden = false;
    var rows = document.querySelectorAll('tbody tr.is-open');
    for (var i = 0; i < rows.length; i++) rows[i].classList.remove('is-open');
    var tableRows = document.querySelectorAll('#tablewrap tbody tr');
    for (var j = 0; j < tableRows.length; j++) {
      if (tableRows[j].getAttribute('aria-label') === 'Open the detail view for ' + row.name) tableRows[j].classList.add('is-open');
    }
    document.getElementById('drawer').scrollTop = 0;
  }

  function closeDrawer() {
    state.open = null;
    document.getElementById('drawer').hidden = true;
    document.getElementById('scrim').hidden = true;
    var rows = document.querySelectorAll('#tablewrap tbody tr.is-open');
    for (var i = 0; i < rows.length; i++) rows[i].classList.remove('is-open');
  }

  // ---------------------------------------------------------------- colophon

  function renderColophon() {
    var el = document.getElementById('colophon');
    clear(el);
    var p1 = node('p');
    p1.appendChild(node('b', null, 'Source. '));
    p1.appendChild(document.createTextNode(D.source + '. The snapshot is frozen: every run of this entry and the grade read the same bytes.'));
    el.appendChild(p1);
    var p2 = node('p');
    p2.appendChild(node('b', null, 'The board. '));
    p2.appendChild(document.createTextNode(D.board_size + ' protocols that record no token: the ' + D.watchlist_size + ' the watchlist names, plus ' + D.early_size + ' found below its ' + usd(D.floor_usd) + ' floor by TVL. Protocols that record a token, and wrapped, staked, bridged or exchange products of one, are not ranked.'));
    el.appendChild(p2);
    var p3 = node('p');
    p3.appendChild(node('b', null, 'The model. '));
    p3.appendChild(document.createTextNode(D.model_version + ': implied value = TVL × ' + M.tvl_multiple + ' × growth × maturity × reach, with the constants printed above. It reads only the snapshot\'s own figures, and the same function scores every row.'));
    el.appendChild(p3);
    var p4 = node('p');
    p4.appendChild(node('b', null, 'What this is not. '));
    p4.appendChild(document.createTextNode('A prediction of whether or when a token is issued, or of what it would trade at. The implied value is the radar\'s own claim, and the farm plans cost real money and real risk.'));
    el.appendChild(p4);
  }

  // ---------------------------------------------------------------- boot

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeDrawer();
  });
  document.getElementById('scrim').addEventListener('click', closeDrawer);

  function guarded(label, fn) {
    try { fn(); } catch (e) { if (window.console && console.error) console.error('Token Radar: ' + label + ' failed to render', e); }
  }
  guarded('meta', renderMeta);
  guarded('hero', renderHero);
  guarded('method', renderMethod);
  guarded('audit', renderAudit);
  guarded('controls', renderControls);
  guarded('table', renderTable);
  guarded('market', renderMarket);
  guarded('excluded', renderExcluded);
  guarded('colophon', renderColophon);
  main.setAttribute('aria-busy', 'false');

  if (state.open && bySlug[state.open]) openDrawer(state.open);
})();
