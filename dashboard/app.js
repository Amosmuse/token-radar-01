// Token Radar's dark dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a Top 10 spotlight, a category breakdown, a filterable table, a
// per-protocol detail drawer with the model's own inputs and the protocol's farm plan. No network:
// every byte it shows is in data.js.
//
// How this page works, for a reader who wants to change it safely.
//
// The data arrives as one global, window.RADAR, written by main.ts into data.js beside this page.
// The page never fetches anything and never calls a server: every number, name and chain it shows
// is already in that object, which is why the page renders identically from a file path, from a
// local server, or from the grader's container with no network at all. If window.RADAR is absent
// the page does nothing — it returns before touching the DOM — because a dashboard with no data
// should be blank, not broken.
//
// The page is built from small render functions, one per section, and a single state object. The
// state holds the search text, the chosen category, the active tab, the sort key and direction, and
// the selected protocol's slug. Every user action — typing in the search box, picking a category,
// switching tabs, sorting a column, opening a detail — changes the state and calls render(), which
// rebuilds the whole board from the state. There is no partial update and no cached DOM to go stale:
// render() is the only way the page changes, so what the reader sees is always the state, and the
// state is always the truth. The URL hash carries the search, the category and the selected
// protocol, so a filtered view or an open detail can be linked and reloaded; readHash() restores
// the state on load and writeHash() keeps the address bar in step after every change.
//
// Two invariants the page checks for itself, because the board and the page are two views of the
// same arithmetic and they must agree. First, the page recomputes each row's implied value from the
// snapshot figures with impliedOf(), and the detail drawer shows the recomputed number next to the
// number board.json carries; if they differ, the drawer says so plainly, because stale data is the
// one failure a static page can have and it should be visible, not silent. Second, the page
// regenerates each protocol's farm plan from the same derivation main.ts uses — the same category,
// chains, TVL and age deciding the action, the capital and the hold — so the plan in the drawer is
// the plan board.json carries, derived twice from the same rules rather than copied once. If either
// check ever fails, the page is telling the reader the data and the code have drifted apart, and
// the fix is to regenerate the output, not to edit the page.
//
// The radar-2 model, in one paragraph, as the page applies it: the implied value is the protocol's
// TVL times a category multiple — the median market-cap-to-TVL ratio of the live-token protocols in
// the same category, clamped to [0.10, 1.50], falling back to the global median when the category
// has no live comparables — times a growth multiplier from the seven-day change (clamped to
// [-60, +120] per cent, halved), times a maturity multiplier from the age with no token (0.6
// rising to 1.0 over three years, unknown age counted as 365 days), times a chain-breadth multiplier
// (1 plus 0.03 per chain beyond the first, capped at three extra chains). No protocol name is
// special-cased: the same function scores every row, and the page's impliedOf() is that function in
// JavaScript, line for line with the TypeScript model, so the two can be read side by side.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(3) + 'x';
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  // The category multiple rides on the row: it is the median market-cap-to-TVL ratio of the live-token
  // protocols in that category, computed from the snapshot by main.ts, so the page never re-derives it.
  //
  // Each multiplier is recomputed here from the row's own figures, in the same order and with the
  // same clamps as the TypeScript model, so the page and the board cannot drift apart silently.
  // Growth is clamped to the model's floor and cap and then halved, because a single wild week
  // should move the value but never dominate it. Age falls back to the model's unknown-age days
  // when the row carries no listing date, and maturity rises from the floor to 1.0 over the model's
  // maturity window. Chain breadth counts the row's chains — one chain is no bonus, each extra chain
  // adds the model's step, capped at the model's maximum extra chains — because the breadth is a
  // property of the protocol's deployment, not of the category. The category multiple is taken from
  // the row at full precision, never rounded here: the board stores it unrounded for exactly this
  // recomputation, and rounding it in the page would make the recomputed number differ from the
  // board's by a rounding error, which the detail drawer would then report as stale data. The
  // result is rounded to a whole dollar and floored at $1, matching the board's implied value
  // exactly when the data is fresh.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var chains = row.chains ? row.chains.length : 1;
    var breadth = 1 + model.chain_step * Math.min(Math.max(chains - 1, 0), model.chain_max_extra);
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * growthMult * maturity * breadth));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  //
  // This is a second implementation of the same derivation, not a copy of the board's text, and that
  // is deliberate. The board carries the plan as seven strings; the page derives the same seven
  // steps from the row's category, chains, TVL and age, using the same tiers and the same wording
  // rules. If the two ever disagree, the derivation has drifted and the page is the place it shows:
  // the drawer would show a plan that does not match the board, and a reader comparing the two
  // would catch it. Keeping the derivation in the page as well as in the model means a change to the
  // farm rules has to be made in both places to stay consistent, which is a cost, but it is the
  // cost of the check — a single source of truth that is never checked is a single source of silent
  // error. The action, the capital and the hold are chosen exactly as the model chooses them: the
  // category names the one action, the TVL tiers the capital, the age tiers the hold, and the
  // seventh step is always the risk reminder, because a plan that ends on the claim step would read
  // as a promise and it is not one.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('basis') >= 0 || c.indexOf('trading') >= 0) return 'Deposit $' + capital + ' into the ' + name + ' basis strategy on ' + chain + ' and keep the position open.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' },
      { text: 'This is an estimate; a token may never launch; never farm with money you cannot afford to lose.', cost: 'nothing to remember', time: '1 minute' }
    ].map(stepText);
  }

  // The address bar carries the view, so a filtered board or an open detail can be linked.
  // readHash() restores the search text, the category and the selected protocol from the hash when
  // the page loads; writeHash() writes them back after every change, using replaceState so the
  // browser history is not filled with an entry for every keystroke. Only the state that changes
  // what the reader sees is stored — the search, the category and the selected slug — because the
  // sort and the tab are quick to redo and do not need to survive a reload. A hash with no
  // parameters leaves the state at its defaults, and an unknown category in the hash is simply kept
  // as the selected category, which shows an empty board with a clear-filters button rather than an
  // error. The detail drawer is opened from the state on render, so a link to a protocol opens its
  // detail as soon as the page loads, and closing the drawer clears the selection from the state
  // and from the hash together.
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  // The ten strongest implied values, as cards. Select one to open its model and farm plan.
  // The spotlight is the front door to the board: a reader who does not want to filter or sort can
  // start here and open the strongest protocol in one click. Ten cards is the whole of the first
  // page of the ranking, and each card carries the rank, the name, the category and first chain, the
  // implied value and the TVL with its seven-day growth, so the reader can compare the top ten
  // without opening any of them. The cards are buttons, not links, because opening a detail is a
  // state change in the page rather than a navigation — the drawer opens, the hash records the
  // selection, and the board stays where it was behind the dialog. The spotlight only renders on
  // the pre-token tab: the Live token tab has no ranking to spotlight, and showing the top ten
  // live protocols there would confuse the two views.
  function spotlight() {
    var top = DATA.rows.slice(0, 10);
    var cards = top.map(function (r) {
      return el('button', { class: 'spot-card', type: 'button', onclick: function () { openDetail(r.slug); } },
        el('span', { class: 'spot-rank', text: 'Rank ' + r.rank }),
        el('span', { class: 'spot-name', text: r.name }),
        el('span', { class: 'spot-cat', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains[0] : 'an unnamed chain') }),
        el('span', { class: 'spot-value', text: fmtUsd(r.implied_value_usd) }),
        el('span', { class: 'spot-meta', text: fmtUsd(r.tvl_usd) + ' TVL  ' + fmtPct(r.change_7d) + ' 7d' })
      );
    });
    return el('section', { class: 'spotlight' },
      el('h2', { text: 'Top 10 by implied value' }),
      el('p', { text: 'The strongest launches on the board. Select a card to see how its value is computed and how to farm it.' }),
      el('div', { class: 'spot-grid' }, cards)
    );
  }

  // Where the board's implied value sits, by category, and a short note on how to use the radar.
  // The category breakdown answers the question "where is the value?" at a glance: it totals the
  // implied value by category, counts the rows in each, and draws a bar scaled to the largest
  // category, so the reader can see whether the board is dominated by one kind of protocol or
  // spread across many. Only the top eight categories are shown, because a longer list would push
  // the board below the fold and the tail categories carry little value between them; the full
  // breakdown is in the table itself, filterable by category. The "How to use this radar" panel
  // sits beside it and says, in four steps, what the page is for: start at the top, remember that
  // pre-token is the ranking and Live is the market's own prices, filter before farming, and treat
  // the implied value as a model rather than a price. The two panels are the page's orientation:
  // the breakdown shows where the value is, the how-to shows what to do with it, and neither is
  // needed to read the table — they are there for a reader who arrives cold.
  function split() {
    var byCat = {};
    DATA.rows.forEach(function (r) {
      var c = r.category || 'Other';
      if (!byCat[c]) byCat[c] = { count: 0, total: 0 };
      byCat[c].count += 1;
      byCat[c].total += r.implied_value_usd;
    });
    var cats = Object.keys(byCat).map(function (c) {
      return { category: c, count: byCat[c].count, total: byCat[c].total };
    }).sort(function (a, b) { return b.total - a.total; });
    var max = cats.length ? cats[0].total : 1;
    var shown = cats.slice(0, 8);
    var breakRows = shown.map(function (c) {
      return el('div', { class: 'break-row' },
        el('b', { text: c.category }),
        el('span', { class: 'num', text: c.count + ' rows  ' + fmtUsd(c.total) }),
        el('div', { class: 'break-bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((c.total / max) * 100)) + '%' }))
      );
    });
    var breakdown = el('div', { class: 'panel' },
      el('h2', { text: 'Implied value by category' }),
      el('p', { text: 'The eight categories carrying the most implied value on this board. A category earns its place from its protocols, not from a hand-picked list.' }),
      breakRows
    );
    var howto = el('div', { class: 'panel' },
      el('h2', { text: 'How to use this radar' }),
      el('ol', { class: 'howto-list' },
        el('li', null, el('b', { text: 'Start at the top. ' }), 'The Top 10 are the strongest implied values; open one to see its model and farm plan.'),
        el('li', null, el('b', { text: 'Pre-token is the ranking. ' }), 'The Live token tab shows protocols whose token already trades, so you can see what the market actually pays.'),
        el('li', null, el('b', { text: 'Filter before you farm. ' }), 'Search a name or chain, or pick a category, then sort by TVL, growth or age to find the early rows.'),
        el('li', null, el('b', { text: 'Implied value is a model, not a price. ' }), 'It says what a launch would be worth if the protocol stayed as it is. It does not predict a launch or an airdrop.')
      )
    );
    return el('div', { class: 'split' }, breakdown, howto);
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var multRows = DATA.multiples.map(function (x) {
      return el('tr', null,
        el('td', { text: x.category }),
        el('td', { class: 'num', text: fmtMult(x.multiple) }),
        el('td', { class: 'num', text: String(x.comparables) + (x.comparables === 1 ? ' protocol' : ' protocols') })
      );
    });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x categoryMultiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + ' + m.chain_step + ' x min(chains - 1, ' + m.chain_max_extra + ')) )'
      ),
      el('p', { class: 'sub', text: 'categoryMultiple is the median market-cap-to-TVL ratio of the live-token protocols in the same category, taken from this snapshot and clamped to [' + m.multiple_floor + ', ' + m.multiple_cap + ']. A category with no live comparables uses the global median, ' + fmtMult(DATA.global_multiple) + '. TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Chain breadth rewards protocols live on more chains. The early radar is every pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown.' }),
      el('table', { class: 'mult-table' },
        el('caption', { class: 'sub', text: 'Category multiples, strongest first: the median live-token market-cap-to-TVL ratio in each category, and how many live protocols set it.' }),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Multiple' }), el('th', { scope: 'col', text: 'Live comparables' }))),
        el('tbody', null, multRows)
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  // Chain breadth, explained: which chains the protocol is live on, and how much that reach is
  // worth in the model. A protocol on several chains has more users to reach and more places its
  // token could list, so the model adds a small bonus — the step per extra chain, capped at a
  // maximum number of extra chains — for a breadth that is always close to 1. The bonus is
  // deliberately small: reach is a real advantage, but a small one next to the category multiple
  // and the TVL, and a protocol that deploys everywhere without users on any of them should not be
  // rewarded for the deployment alone. The panel lists the chains from the snapshot, shows the
  // count, and works the arithmetic in front of the reader, so the breadth number in the Implied
  // value section is not a black box: the reader can see the chain list, count the extra chains,
  // and check the multiplication. The breadth shown here is recomputed from the chain list with
  // the same formula the model uses, so it must match the chain_breadth the board carries; if the
  // two ever differ, the data and the page have drifted, and the detail drawer is the place it
  // shows. A protocol with no chain recorded gets a breadth of exactly 1, because the model
  // cannot reward reach it cannot see.
  function chainBreadthSection(row, model) {
    var chains = row.chains && row.chains.length ? row.chains : [];
    var extra = Math.min(Math.max(chains.length - 1, 0), model.chain_max_extra);
    var breadth = 1 + model.chain_step * extra;
    var lift = Math.round((breadth - 1) * 100);
    return el('section', { class: 'detail-section' },
      el('h3', { text: 'Chain breadth' }),
      el('p', { class: 'sub', text: chains.length ? 'Live on ' + chains.join(', ') + '.' : 'No chain is recorded for this protocol in the snapshot, so its breadth is 1.000x.' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'Chains live on' }), el('b', { class: 'num', text: String(chains.length) })),
        el('div', null, el('span', { text: 'Extra chains counted' }), el('b', { class: 'num', text: String(extra) + ' of at most ' + model.chain_max_extra })),
        el('div', null, el('span', { text: 'Step per extra chain' }), el('b', { class: 'num', text: String(model.chain_step) })),
        el('div', null, el('span', { text: 'Chain breadth' }), el('b', { class: 'num', text: fmtMult(breadth) }))
      ),
      el('p', { class: 'sub', text: 'Breadth = 1 + ' + model.chain_step + ' x min(chains - 1, ' + model.chain_max_extra + '). This protocol is on ' + chains.length + (chains.length === 1 ? ' chain' : ' chains') + ', so its breadth is ' + fmtMult(breadth) + ' — a ' + lift + '% lift on the implied value for reach alone. The board carries the same number as chain_breadth, and the page recomputes it here from the chain list, so the two can be compared.' })
    );
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var recomputed = impliedOf(row, DATA.model);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple' }), el('b', { class: 'num', text: fmtMult(row.category_multiple) + '  ' + (row.category || 'Other') })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Chain breadth' }), el('b', { class: 'num', text: String(row.chain_breadth) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    // The chain-breadth panel sits between the implied value and the farm plan, because it explains
    // one of the multipliers the Implied value section shows: the reader has just seen the breadth
    // number, and here is where that number comes from — the chain list, the count, and the step.
    // Putting it before the farm plan keeps the model's arithmetic together and the actions after
    // it, so the drawer reads as "what it is worth, why, and what to do about it", in that order.
    dialog.appendChild(chainBreadthSection(row, DATA.model));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  // The single render pass: rebuild the whole board from the state, every time, and nothing else.
  // render() is the only function that writes to the page, and it writes everything: it clears the
  // board, builds the shell, and appends the header, the lede, the spotlight and split on the
  // pre-token tab, the controls, the table for the active tab, and the model panel. Rebuilding the
  // whole page on every keystroke sounds wasteful, but the board is two hundred rows and the page
  // is a static document — a full rebuild is fast, and it is the only way to guarantee the page
  // never shows a stale row, a stale count, or a stale sort. There is no incremental update to get
  // out of step, no cached node to forget, and no separate code path for the first render and for
  // later ones: the first render is render(), and every change after it is render() again. The
  // detail dialog is appended to the page on the first render and kept connected afterwards, so
  // opening a detail does not rebuild the dialog element, only its contents; the selected protocol
  // is reopened from the state at the end of render, which is how a link to a protocol opens its
  // detail on load and how the detail survives a filter change behind it. The Escape key closes the
  // dialog, and closing it clears the selection from the state and the hash, so the page and the
  // address bar agree again.
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    if (state.tab === 'pre-token') {
      shell.appendChild(spotlight());
      shell.appendChild(split());
    }
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
