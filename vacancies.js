(() => {
  'use strict';
  const card = document.getElementById('ledige-stillinger');
  if (!card) return;

  const api = 'https://api.statbank.dk/v1/';
  const quarter = /^\d{4}K[1-4]$/;
  const fmt = (value, digits = 0) => value.toLocaleString('da-DK', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  });
  const label = period => period.slice(-1) + '. kvartal ' + period.slice(0, 4);
  const serial = period => Number(period.slice(0, 4)) * 4 + Number(period.slice(-1)) - 1;
  let rows = [];

  async function getJson(url) {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('Statistikbanken svarede med ' + response.status);
    return response.json();
  }

  function selection(meta) {
    const variables = meta.variables;
    const branch = variables.find(variable => variable.values.some(value => value.id === 'A-V' && /brancher i alt/i.test(value.text)));
    const unit = variables.find(variable => variable.id.toUpperCase() === 'ENHED');
    const season = variables.find(variable => variable.values.some(value => /^sæsonkorrigeret$/i.test(value.text.trim())));
    const time = variables.find(variable => variable.time);
    const count = unit?.values.find(value => /^ledige stillinger.*antal/i.test(value.text.trim()));
    const rate = unit?.values.find(value => /^andel ledige stillinger/i.test(value.text.trim()));
    const adjusted = season?.values.find(value => /^sæsonkorrigeret$/i.test(value.text.trim()));
    if (!branch || !season || !time || !count || !rate || !adjusted) {
      throw new Error('LSK15 har ændret tabelvalg');
    }
    const query = new URLSearchParams({
      [branch.id]: 'A-V', [unit.id]: count.id + ',' + rate.id,
      [season.id]: adjusted.id, [time.id]: '*', lang: 'da'
    });
    return { query, timeId: time.id, unitId: unit.id, countId: count.id, rateId: rate.id };
  }

  function decode(payload, config) {
    const dataset = payload.dataset;
    const dimensions = dataset.dimension;
    const ids = dimensions.id;
    const sizes = dimensions.size;
    const timeId = ids.find(id => id.toLowerCase() === config.timeId.toLowerCase());
    const unitId = ids.find(id => id.toLowerCase() === config.unitId.toLowerCase());
    if (!timeId || !unitId) throw new Error('Uventede dimensioner fra LSK15');

    function value(period, unit) {
      let index = 0;
      for (const [i, id] of ids.entries()) {
        if (id !== timeId && id !== unitId && sizes[i] !== 1) throw new Error('Uventet antal filtre');
        const code = id === timeId ? period : id === unitId ? unit : null;
        const position = code === null ? 0 : dimensions[id].category.index[code];
        if (!Number.isInteger(position)) throw new Error('Uventet kode fra LSK15');
        index = index * sizes[i] + position;
      }
      const result = dataset.value[index];
      return Number.isFinite(result) && result >= 0 ? result : null;
    }

    const result = Object.keys(dimensions[timeId].category.index).filter(period => quarter.test(period)).sort().map(period => ({
      period, count: value(period, config.countId), rate: value(period, config.rateId)
    }));
    if (!result.length || !result.some(row => row.count !== null) || !result.some(row => row.rate !== null)
        || result.some(row => row.rate > 100)) throw new Error('Ufuldstændige LSK15-tal');
    return result.filter(row => row.count !== null || row.rate !== null);
  }

  function chart(key, shown, start, end) {
    const digits = key === 'rate' ? 1 : 0;
    const peak = Math.max(key === 'rate' ? 1 : 1000, ...shown.map(row => row[key] ?? 0));
    const step = key === 'rate' ? Math.max(0.5, Math.ceil(peak / 2.5) / 2) : Math.max(1000, Math.ceil(peak / 50000) * 10000);
    const ticks = Math.ceil(peak / step);
    const y = value => 130 - 120 * value / (ticks * step);
    let markup = '';
    for (let i = 0; i <= ticks; i++) {
      const height = y(i * step);
      markup += '<path d="M0 ' + height + 'h520" stroke="#d5dfdc"/><text x="528" y="' +
        (height + 4) + '">' + fmt(i * step, digits) + (digits ? ' %' : '') + '</text>';
    }
    let previous = null;
    let path = '';
    for (const row of shown) {
      if (row[key] === null) continue;
      const current = serial(row.period);
      path += (previous === current - 1 ? 'L' : 'M') + (520 * (current - start) / (end - start)).toFixed(2) +
        ' ' + y(row[key]).toFixed(2) + ' ';
      previous = current;
    }
    const color = key === 'rate' ? '#9b4730' : '#006d66';
    card.querySelector('[data-series="' + key + '"]').innerHTML = markup + '<path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="3"/>';
  }

  function render() {
    if (!rows.length) return;
    const years = Number(document.querySelector('.global-periods button[aria-pressed="true"]')?.dataset.years) || 3;
    const last = rows.at(-1);
    const end = serial(last.period);
    const start = end - years * 4;
    const shown = rows.filter(row => serial(row.period) >= start);
    const display = (value, digits) => value === null ? 'Mangler' : fmt(value, digits);
    card.querySelector('.eyebrow span').textContent = label(last.period);
    card.querySelector('[data-vacancy="count"]').textContent = display(last.count, 0);
    card.querySelector('[data-vacancy="rate"]').textContent = display(last.rate, 1);
    const body = card.querySelector('tbody');
    body.replaceChildren();
    for (const row of [...shown].reverse()) {
      const tr = body.insertRow();
      const period = document.createElement('th');
      period.scope = 'row';
      period.textContent = label(row.period);
      tr.appendChild(period);
      tr.insertCell().textContent = display(row.count, 0);
      tr.insertCell().textContent = row.rate === null ? 'Mangler' : fmt(row.rate, 1) + ' %';
    }
    chart('count', shown, start, end);
    chart('rate', shown, start, end);
    card.querySelector('.axis span:first-child').textContent = label(Math.floor(start / 4) + 'K' + (start % 4 + 1));
    card.querySelector('.axis span:last-child').textContent = label(last.period);
    card.querySelector('[data-vacancy-data]').hidden = false;
  }

  document.querySelector('.global-periods')?.addEventListener('click', event => {
    if (event.target.closest('button[data-years]')) queueMicrotask(render);
  });
  const status = card.querySelector('[data-vacancy-status]');
  getJson(api + 'tableinfo/LSK15?format=JSON&lang=da')
    .then(async meta => {
      const config = selection(meta);
      rows = decode(await getJson(api + 'data/LSK15/JSONSTAT?' + config.query), config);
      render();
      status.hidden = true;
    })
    .catch(() => {
      status.textContent = 'Statistikbankens tal kunne ikke hentes. Prøv at genindlæse siden, eller åbn LSK15 via kildelinket.';
    });
})();
