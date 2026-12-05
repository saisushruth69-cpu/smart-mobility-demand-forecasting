
const $ = (s) => document.querySelector(s);
let latestPredictedDemand = null;

const hourSelect = document.querySelector('select[name="hour"]');

for (let h = 0; h < 24; h++) {
  const option = document.createElement('option');
  option.value = h;
  option.textContent = `${String(h).padStart(2, '0')}:00`;
  if (h === 17) option.selected = true;
  hourSelect.appendChild(option);
}

function formPayload(form) {
  const data = Object.fromEntries(new FormData(form).entries());

  return {
    year: Number(data.year),
    season: Number(data.season),
    month: Number(data.month),
    hour: Number(data.hour),
    holiday: Number(data.holiday),
    weekday: Number(data.weekday),
    workingday: Number(data.workingday),
    weathersit: Number(data.weathersit),
    temp: Number(data.temp),
    atemp: Number(data.atemp),
    hum: Number(data.hum),
    windspeed: Number(data.windspeed)
  };
}

// ---------------- FORECAST ----------------

$('#forecastForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const status = $('#formStatus');
  status.textContent = 'Calculating…';
  $('#resultBadge').textContent = 'RUNNING';

  try {
    const response = await fetch('/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formPayload(event.target))
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.detail || 'Prediction failed');
    }

    latestPredictedDemand = Number(result.predicted_demand);

    $('#capacityPlanner').hidden = false;
    $('#capacityResults').hidden = true;
    $('#capacityStatus').textContent =
      'Forecast ready. Enter fleet figures and calculate an allocation plan.';

    $('#predictedDemand').textContent =
      latestPredictedDemand.toLocaleString();

    $('#profileValue').textContent = result.demand_profile;
    $('#recommendationValue').textContent = result.recommendation;

    $('#resultProfile').textContent =
      result.demand_profile === 'High Demand'
        ? 'The selected conditions point to a busy period. Consider increasing availability.'
        : result.demand_profile === 'Low Demand'
          ? 'The selected conditions point to a quieter period.'
          : 'The selected conditions sit in the normal operating range.';

    $('#resultBadge').textContent = 'COMPLETE';
    $('#heroDemand').textContent = latestPredictedDemand.toLocaleString();
    $('#heroProfile').textContent = result.demand_profile;

    status.textContent = 'Forecast updated just now.';

  } catch (error) {
    $('#resultBadge').textContent = 'ERROR';
    status.textContent = error.message;
  }
});

// ---------------- CAPACITY ALLOCATION ----------------

$('#capacityForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  if (latestPredictedDemand === null) {
    $('#capacityStatus').textContent =
      'Run a demand forecast before calculating capacity.';
    return;
  }

  const form = Object.fromEntries(new FormData(event.target).entries());

  const payload = {
    predicted_demand: latestPredictedDemand,
    total_fleet: Number(form.total_fleet),
    available_bikes: Number(form.available_bikes),
    safety_buffer_percent: Number(form.safety_buffer_percent)
  };

  const status = $('#capacityStatus');
  status.textContent = 'Calculating fleet allocation…';

  try {
    const response = await fetch('/api/capacity-allocation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.detail || 'Capacity calculation failed');
    }

    $('#capacityTarget').textContent =
      Number(result.target_bikes).toLocaleString();

    $('#capacityDeploy').textContent =
      Number(result.bikes_to_deploy).toLocaleString();

    $('#capacitySurplus').textContent =
      Number(result.surplus_bikes).toLocaleString();

    $('#capacityUtilization').textContent =
      `${result.fleet_utilization_percent}%`;

    $('#capacityResultStatus').textContent = result.status.toUpperCase();
    $('#capacityRecommendation').textContent = result.recommendation;

    $('#capacityShortage').textContent =
      result.remaining_shortage > 0
        ? `Unmet target after deployment: ${result.remaining_shortage} bicycles. Fleet capacity gap: ${result.fleet_capacity_gap}.`
        : `No remaining shortage. ${result.deployable_bikes} bicycles are not currently available for deployment.`;

    $('#capacityResults').hidden = false;
    status.textContent = 'Capacity allocation calculated successfully.';

  } catch (error) {
    $('#capacityResults').hidden = true;
    status.textContent = error.message;
  }
});

// ---------------- CHART FUNCTIONS ----------------

function maxValue(items, key) {
  return Math.max(...items.map(x => Number(x[key]) || 0), 1);
}

function renderHourChart(items) {
  const el = $('#hourChart');
  const max = maxValue(items, 'cnt');

  el.innerHTML = '';

  items.forEach(item => {
    const bar = document.createElement('div');
    bar.className = 'bar';

    bar.style.height =
      `${Math.max(4, (Number(item.cnt) / max) * 100)}%`;

    bar.title =
      `${item.hr}:00 — ${Math.round(item.cnt)} bikes`;

    bar.innerHTML =
      `<span class="bar-label">${item.hr}</span>`;

    el.appendChild(bar);
  });
}

function renderMiniBars(el, items, labelFn) {
  const max = maxValue(items, 'cnt');
  el.innerHTML = '';

  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'mini-row';

    const label = document.createElement('span');
    label.textContent = labelFn(item);

    const track = document.createElement('span');
    track.className = 'mini-track';

    const fill = document.createElement('span');
    fill.className = 'mini-fill';
    fill.style.width =
      `${(Number(item.cnt) / max) * 100}%`;

    track.appendChild(fill);

    const value = document.createElement('span');
    value.className = 'mini-value';
    value.textContent = Math.round(item.cnt);

    row.append(label, track, value);
    el.appendChild(row);
  });
}

// ---------------- NEW: DEMAND PROFILE DISTRIBUTION ----------------

function renderDemandProfileChart(items) {
  const el = $('#demandProfileChart');

  if (!el) return;

  el.innerHTML = '';

  if (!items || items.length === 0) {
    el.textContent = 'No demand profile data available.';
    return;
  }

  const profiles = [
    'Low Demand',
    'Medium Demand',
    'High Demand'
  ];

  const orderedItems = profiles
    .map(profile => items.find(item => item.profile === profile))
    .filter(Boolean);

  orderedItems.forEach(item => {
    const percentage = Number(item.percentage) || 0;
    const count = Number(item.count) || 0;

    const row = document.createElement('div');
    row.className = 'mini-row';

    const label = document.createElement('span');
    label.textContent = item.profile;

    const track = document.createElement('span');
    track.className = 'mini-track';

    const fill = document.createElement('span');
    fill.className = 'mini-fill';
    fill.style.width = `${Math.min(100, Math.max(0, percentage))}%`;

    track.appendChild(fill);

    const value = document.createElement('span');
    value.className = 'mini-value';
    value.textContent = `${percentage.toFixed(2)}%`;

    row.append(label, track, value);

    const countLabel = document.createElement('small');
    countLabel.textContent = `${count.toLocaleString()} records`;
    countLabel.style.gridColumn = '1 / -1';
    countLabel.style.fontSize = '11px';
    countLabel.style.opacity = '0.7';

    el.append(row, countLabel);
  });
}

// ---------------- LOAD ANALYTICS ----------------

async function loadAnalytics() {
  try {
    const response = await fetch('/api/analytics');

    if (!response.ok) {
      throw new Error('Unable to load analytics');
    }

    const data = await response.json();

    renderHourChart(data.hourly_demand || []);

    const weekdays = [
      'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'
    ];

    renderMiniBars(
      $('#weekdayChart'),
      data.weekday_demand || [],
      x => weekdays[x.weekday] ?? x.weekday
    );

    const weather = [
      'Clear', 'Mist', 'Rain', 'Storm'
    ];

    renderMiniBars(
      $('#weatherChart'),
      data.weather_demand || [],
      x => weather[(x.weathersit || 1) - 1] ?? x.weathersit
    );

    // Load actual clustering distribution from backend
    renderDemandProfileChart(
      data.demand_profile_distribution || []
    );

  } catch (error) {
    $('#hourChart').textContent = 'Analytics unavailable.';
    $('#demandProfileChart').textContent =
      'Demand profile data unavailable.';

    console.error('Analytics error:', error);
  }
}


// ---------------- DATABASE HISTORY ----------------

function formatHistoryDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function addHistoryCell(row, value, className = '') {
  const cell = document.createElement('td');
  cell.textContent = value === null || value === undefined || value === ''
    ? '—'
    : String(value);
  if (className) cell.className = className;
  row.appendChild(cell);
}

function renderHistoryRows(body, records, columns, emptyMessage) {
  body.innerHTML = '';

  if (!records || records.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = columns.length;
    cell.className = 'history-empty';
    cell.textContent = emptyMessage;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  records.forEach(record => {
    const row = document.createElement('tr');
    columns.forEach(column => {
      let value = record[column.key];
      if (column.key === 'created_at') value = formatHistoryDate(value);
      if (column.format) value = column.format(value, record);
      addHistoryCell(row, value);
    });
    body.appendChild(row);
  });
}

async function loadHistory() {
  const status = $('#historyStatus');
  const refreshButton = $('#refreshHistory');

  if (!status || !refreshButton) return;

  status.textContent = 'Loading saved records…';
  refreshButton.disabled = true;

  try {
    const response = await fetch('/api/history');
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || 'Unable to load database history');
    }

    const predictions = data.prediction_history || [];
    const allocations = data.capacity_history || [];

    $('#predictionHistoryCount').textContent =
      `${predictions.length} records`;
    $('#capacityHistoryCount').textContent =
      `${allocations.length} records`;

    renderHistoryRows(
      $('#predictionHistoryBody'),
      predictions,
      [
        { key: 'created_at' },
        { key: 'hour', format: value => value === null ? '—' : `${String(value).padStart(2, '0')}:00` },
        { key: 'predicted_demand' },
        { key: 'demand_profile' }
      ],
      'No predictions have been saved yet.'
    );

    renderHistoryRows(
      $('#capacityHistoryBody'),
      allocations,
      [
        { key: 'created_at' },
        { key: 'predicted_demand' },
        { key: 'bikes_to_deploy' },
        { key: 'recommendation' }
      ],
      'No capacity allocations have been saved yet.'
    );

    status.textContent =
      `Loaded ${predictions.length} predictions and ${allocations.length} capacity records.`;
  } catch (error) {
    status.textContent = `History unavailable: ${error.message}`;
    renderHistoryRows($('#predictionHistoryBody'), [], [], 'Could not load prediction history.');
    renderHistoryRows($('#capacityHistoryBody'), [], [], 'Could not load capacity history.');
    console.error('History error:', error);
  } finally {
    refreshButton.disabled = false;
  }
}

const refreshHistoryButton = $('#refreshHistory');
if (refreshHistoryButton) {
  refreshHistoryButton.addEventListener('click', loadHistory);
}


// ---------------- MODEL EVALUATION ----------------

function renderEvaluationBars(data) {
  const container = $('#evaluationBars');
  if (!container) return;
  container.innerHTML = '';

  const metrics = [
    { label: 'MAE', rf: Number(data.random_forest.mae), baseline: Number(data.baseline.mae) },
    { label: 'RMSE', rf: Number(data.random_forest.rmse), baseline: Number(data.baseline.rmse) }
  ];

  metrics.forEach(metric => {
    const max = Math.max(metric.rf, metric.baseline, 1);
    [
      { name: `${metric.label} RF`, value: metric.rf, cls: 'rf' },
      { name: `${metric.label} base`, value: metric.baseline, cls: 'base' }
    ].forEach(item => {
      const row = document.createElement('div');
      row.className = 'evaluation-bar-group';

      const label = document.createElement('span');
      label.textContent = item.name;

      const track = document.createElement('span');
      track.className = 'evaluation-bar-track';

      const fill = document.createElement('span');
      fill.className = `evaluation-bar-fill ${item.cls}`;
      fill.style.width = `${Math.max(0, Math.min(100, item.value / max * 100))}%`;
      track.appendChild(fill);

      const value = document.createElement('strong');
      value.textContent = item.value.toFixed(2);

      row.append(label, track, value);
      container.appendChild(row);
    });
  });
}

function renderEvaluationLineChart(sample) {
  const container = $('#evaluationLineChart');
  if (!container) return;

  if (!sample || sample.length === 0) {
    container.textContent = 'No test sample is available.';
    return;
  }

  const width = 900;
  const height = 230;
  const pad = { top: 12, right: 16, bottom: 30, left: 42 };
  const values = sample.flatMap(row => [
    Number(row.actual), Number(row.random_forest), Number(row.baseline)
  ]).filter(Number.isFinite);

  const min = Math.min(0, ...values);
  const max = Math.max(...values, 1);
  const range = max - min || 1;
  const x = index => pad.left + (index / Math.max(sample.length - 1, 1)) * (width - pad.left - pad.right);
  const y = value => height - pad.bottom - ((value - min) / range) * (height - pad.top - pad.bottom);

  const series = [
    { key: 'actual', color: '#83a96d' },
    { key: 'random_forest', color: '#477db5' },
    { key: 'baseline', color: '#d7a84e' }
  ];

  const grid = [0, 0.25, 0.5, 0.75, 1].map(fraction => {
    const yy = height - pad.bottom - fraction * (height - pad.top - pad.bottom);
    const label = Math.round(min + fraction * range);
    return `<line x1="${pad.left}" y1="${yy}" x2="${width-pad.right}" y2="${yy}" stroke="currentColor" opacity=".13"/><text x="${pad.left-8}" y="${yy+4}" text-anchor="end" fill="currentColor" opacity=".65" font-size="11">${label}</text>`;
  }).join('');

  const lines = series.map(item => {
    const points = sample.map((row, index) =>
      `${x(index).toFixed(1)},${y(Number(row[item.key])).toFixed(1)}`
    ).join(' ');
    return `<polyline points="${points}" fill="none" stroke="${item.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  }).join('');

  const xLabels = [0, Math.floor((sample.length - 1) / 2), sample.length - 1]
    .filter((value, index, array) => array.indexOf(value) === index)
    .map(index => `<text x="${x(index)}" y="${height-7}" text-anchor="middle" fill="currentColor" opacity=".65" font-size="11">${String(sample[index].date).slice(5)} ${String(sample[index].hour).padStart(2,'0')}:00</text>`)
    .join('');

  container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Actual bicycle demand compared with Random Forest and baseline predictions">${grid}${lines}${xLabels}</svg>`;
}

async function loadModelEvaluation() {
  const status = $('#evaluationStatus');
  const refresh = $('#refreshEvaluation');
  if (!status || !refresh) return;

  status.textContent = 'Loading model evaluation…';
  refresh.disabled = true;

  try {
    const response = await fetch('/api/model-evaluation');
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || 'Evaluation request failed');

    $('#rfMae').textContent = Number(data.random_forest.mae).toFixed(2);
    $('#baselineMae').textContent = Number(data.baseline.mae).toFixed(2);
    $('#rfRmse').textContent = Number(data.random_forest.rmse).toFixed(2);
    $('#baselineRmse').textContent = Number(data.baseline.rmse).toFixed(2);
    $('#evaluationTrainingRecords').textContent = Number(data.training_records).toLocaleString();
    $('#evaluationTestingRecords').textContent = Number(data.testing_records).toLocaleString();
    $('#evaluationTestingPeriod').textContent = `${data.testing_start_date} to ${data.testing_end_date}`;
    $('#evaluationMethod').textContent = data.method || '—';
    $('#baselineDescription').textContent = data.baseline_description || '';

    renderEvaluationBars(data);
    renderEvaluationLineChart(data.sample || []);

    const maeImprovement = data.baseline.mae > 0
      ? ((data.baseline.mae - data.random_forest.mae) / data.baseline.mae * 100)
      : 0;
    status.textContent = `Evaluation complete. Random Forest MAE is ${maeImprovement.toFixed(1)}% lower than the baseline on the held-out test set.`;
  } catch (error) {
    status.textContent = `Evaluation unavailable: ${error.message}`;
    console.error('Model evaluation error:', error);
  } finally {
    refresh.disabled = false;
  }
}

const refreshEvaluationButton = $('#refreshEvaluation');
if (refreshEvaluationButton) {
  refreshEvaluationButton.addEventListener('click', loadModelEvaluation);
}

// ---------------- DARK / LIGHT THEME ----------------

const themeBtn = $('#themeBtn');

function applyTheme(theme) {
  document.body.classList.toggle(
    'theme-dark',
    theme === 'dark'
  );

  themeBtn.textContent =
    theme === 'dark' ? '☀' : '◐';

  themeBtn.setAttribute(
    'aria-label',
    theme === 'dark'
      ? 'Switch to light theme'
      : 'Switch to dark theme'
  );

  localStorage.setItem('rideflow-theme', theme);
}

applyTheme(localStorage.getItem('rideflow-theme') || 'light');

themeBtn.addEventListener('click', () => {
  applyTheme(
    document.body.classList.contains('theme-dark')
      ? 'light'
      : 'dark'
  );
});

// Initial analytics and database history loading
loadAnalytics();
loadHistory();
loadModelEvaluation();
