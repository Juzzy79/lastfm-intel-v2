// Manual Override — Dynamic UI Components (v2 Overhaul)
// Supports 5 Intelligence Tabs: rolling, behavioral, velocity, pattern-intel, epochs

function setupDynamicTabs() {
  const navLinks = document.querySelectorAll('.nav a[href="#behavioral"], .nav a[href="#velocity"], .nav a[href="#rolling"], .nav a[href="#pattern-intel"], .nav a[href="#epochs"]');
  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const target = link.getAttribute('href').slice(1);
      const intelSec = document.getElementById('intelligence');
      if (intelSec) intelSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      showDynamicSection(target);
    });
  });
}

async function showDynamicSection(section) {
  ['rolling', 'behavioral', 'velocity', 'pattern-intel', 'epochs'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });

  document.querySelectorAll('.intel-tab').forEach(t => {
    t.classList.toggle('active', t.getAttribute('data-section') === section);
  });

  const el = document.getElementById(section);
  if (el) el.style.display = 'block';

  await new Promise(r => requestAnimationFrame(r));

  if (section === 'behavioral') {
    await loadBehavioralMetrics();
    renderBehavioralDashboard();
  } else if (section === 'velocity') {
    await loadVelocityMetrics();
    renderVelocityDashboard();
  } else if (section === 'rolling') {
    await loadRollingMetrics();
    renderRollingDashboard();
  } else if (section === 'pattern-intel') {
    if (typeof renderUnifiedPatternIntel === 'function') renderUnifiedPatternIntel();
  } else if (section === 'epochs') {
    if (typeof renderMusicalEpochs === 'function') renderMusicalEpochs();
  }
}

function renderBehavioralDashboard() {
  const data = window.DYNAMIC_BEHAVIORAL;
  if (!data) return;

  document.getElementById('behavioral-loading').style.display = 'none';
  document.getElementById('behavioral-content').style.display = 'block';

  renderStickinessCard(data.stickiness);
  renderDecayTracker(data.decay);
  renderRecencyWeighted(data.recency);
  renderPassiveMode(data.passive);
}

function renderStickinessCard(stickiness) {
  const ratio = stickiness.ratio;
  const circumference = 2 * Math.PI * 40;
  const offset = circumference - (ratio * circumference);

  const circle = document.getElementById('stickiness-circle');
  if (circle) circle.style.strokeDashoffset = offset;

  const value = document.getElementById('stickiness-value');
  if (value) value.textContent = `${Math.round(ratio * 100)}%`;

  const firstListens = document.getElementById('stickiness-first-listens');
  if (firstListens) firstListens.textContent = stickiness.firstListens;

  const retained = document.getElementById('stickiness-retained');
  if (retained) retained.textContent = stickiness.retained;

  const trend = document.getElementById('stickiness-trend');
  if (trend && stickiness.history.length > 1) {
    const last = stickiness.history[stickiness.history.length - 1].ratio;
    const prev = stickiness.history[stickiness.history.length - 2].ratio;
    const diff = last - prev;
    if (diff > 0) trend.innerHTML = `<span style="color:var(--green)">↑${diff}%</span>`;
    else if (diff < 0) trend.innerHTML = `<span style="color:var(--red)">↓${Math.abs(diff)}%</span>`;
    else trend.textContent = '→';
  } else if (trend) {
    trend.textContent = 'Multi-day';
  }
}

function renderDecayTracker(decay) {
  const canvas = document.getElementById('decay-chart');
  if (!canvas) return;

  if (window.decayChartInstance) window.decayChartInstance.destroy();

  const curves = (decay.curves || []).slice(0, 8);
  if (!curves.length) {
    canvas.parentElement.innerHTML = '<div class="playlist-empty"><span class="big">INSUFFICIENT DATA</span>Need more listening history for decay analysis</div>';
    return;
  }

  const colors = ['rgba(255,48,64,0.8)', 'rgba(0,212,255,0.8)', 'rgba(245,166,35,0.8)', 'rgba(0,230,118,0.8)', 'rgba(167,139,250,0.8)'];
  const datasets = curves.slice(0, 5).map((curve, idx) => {
    const series = curve.postPeakSeries || Object.values(curve.daily || {});
    return {
      label: `${curve.artist} (peak ${curve.peakCount})`,
      data: series,
      borderColor: colors[idx % colors.length],
      backgroundColor: colors[idx % colors.length].replace('0.8', '0.12'),
      fill: false,
      tension: 0.35,
      pointRadius: 2,
      borderWidth: 2
    };
  });

  const maxLen = Math.max(...datasets.map(d => d.data.length), 1);
  if (typeof window.Chart !== 'undefined') {
    window.decayChartInstance = new Chart(canvas, {
      type: 'line',
      data: {
        labels: Array.from({length: maxLen}, (_, i) => i === 0 ? 'Peak' : `+${i}d`),
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#9aafc4', font: { size: 10 } } } },
        scales: {
          y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#6b7f96', font: { size: 10 } } },
          x: { grid: { display: false }, ticks: { color: '#6b7f96', font: { size: 10 } }, title: { display: true, text: 'Days Since Peak Obsession', color: '#6b7f96' } }
        }
      }
    });
  }

  const stats = document.getElementById('decay-stats');
  if (stats) {
    stats.innerHTML = curves.slice(0, 6).map(c => `
      <div class="decay-badge">
        <span class="artist">${c.artist}</span>
        <span class="half-life">Peak ${c.peakCount} plays · Half-life: ${c.halfLife}d</span>
      </div>
    `).join('');
  }
}

function renderRecencyWeighted(recency) {
  const list = document.getElementById('recency-top-artists');
  if (!list) return;
  const maxWeight = recency.artists[0]?.weight || 1;
  list.innerHTML = recency.artists.slice(0, 10).map((a, i) => {
    const barWidth = (a.weight / maxWeight * 100).toFixed(0);
    return `<div class="recency-item">
      <div class="recency-rank">${i + 1}</div>
      <div class="recency-name">${a.artist}</div>
      <div class="recency-bar-wrap"><div class="recency-bar-fill" style="width:${barWidth}%"></div></div>
      <div class="recency-weight">${a.weight.toFixed(1)}</div>
    </div>`;
  }).join('');
}

function renderPassiveMode(passive) {
  const activeBar = document.getElementById('passive-bar-active');
  if (activeBar) activeBar.style.width = `${passive.activePct}%`;
  const activePct = document.getElementById('passive-active-pct');
  if (activePct) activePct.textContent = `${passive.activePct}%`;
  const passivePct = document.getElementById('passive-passive-pct');
  if (passivePct) passivePct.textContent = `${passive.passivePct}%`;
  const insights = document.getElementById('passive-insights');
  if (insights) {
    insights.innerHTML = passive.insights.map(i => `<div class="passive-insight">${i}</div>`).join('');
  }
}

function renderVelocityDashboard() {
  const data = window.DYNAMIC_VELOCITY;
  if (!data) return;

  document.getElementById('velocity-loading').style.display = 'none';
  document.getElementById('velocity-content').style.display = 'block';

  renderBPMHeatmap(data.tempoCircadian);
  renderGenreEntropy(data.genreEntropy);
  renderMoodProfile(data.moodProfile);
}

function renderBPMHeatmap(tempoData) {
  const heatmap = document.getElementById('bpm-heatmap');
  const labels = document.getElementById('bpm-heatmap-labels');
  const outliers = document.getElementById('bpm-outliers');
  if (!heatmap) return;

  const maxBPM = Math.max(...Object.values(tempoData.bpmByHour).map(h => h.avg), 1);
  heatmap.innerHTML = Array.from({length: 24}, (_, h) => {
    const hourData = tempoData.bpmByHour[h];
    const bpm = hourData?.avg || 0;
    const count = hourData?.count || 0;
    const intensity = bpm / maxBPM;
    const r = Math.round(80 + intensity * 175);
    const g = Math.round(48 + (1 - intensity) * 60);
    const b = Math.round(120 - intensity * 60);
    const opacity = 0.2 + (intensity * 0.8);
    const isOutlier = tempoData.outliers.some(o => o.hour === h);
    return `<div class="bpm-cell ${isOutlier ? 'outlier' : ''}" style="background:rgba(${r},${g},${b},${opacity})" title="${h}:00 — Avg BPM: ${bpm} (${count} tracks)">
      <div class="bpm-cell-value">${bpm || '—'}</div>
    </div>`;
  }).join('');

  if (labels) {
    labels.innerHTML = Array.from({length: 24}, (_, h) =>
      `<div class="bpm-heatmap-label">${h % 3 === 0 ? h : ''}</div>`
    ).join('');
  }

  if (outliers && tempoData.outliers.length) {
    outliers.innerHTML = `<div class="bpm-outliers-title">Outlier Echoes — High BPM During Quiet Hours</div>` +
      tempoData.outliers.map(o => `
        <div class="bpm-outlier-item">
          <span class="track">${o.track}</span>
          <span class="artist">${o.artist}</span>
          <span class="hour">${o.hour}:00</span>
          <span class="bpm">${o.bpm} BPM</span>
        </div>
      `).join('');
  } else if (outliers) {
    outliers.innerHTML = '<div class="passive-insight">No significant late-night tempo outliers detected in window</div>';
  }
}

function renderGenreEntropy(entropy) {
  const sliderFill = document.getElementById('entropy-slider-fill');
  const sliderHandle = document.getElementById('entropy-slider-handle');
  const value = document.getElementById('entropy-value');
  const subtitle = document.getElementById('entropy-subtitle');
  const genres = document.getElementById('entropy-genres');

  if (sliderFill) sliderFill.style.width = `${entropy.entropy}%`;
  if (sliderHandle) sliderHandle.style.left = `${entropy.entropy}%`;
  if (value) value.textContent = entropy.entropy.toFixed(2);

  if (subtitle) {
    if (entropy.entropy > 70) subtitle.textContent = 'Highly diverse listening pattern';
    else if (entropy.entropy > 40) subtitle.textContent = 'Balanced variety with anchor genre focus';
    else subtitle.textContent = 'Hyper-focused listening mode';
  }

  if (genres) {
    genres.innerHTML = entropy.topGenres.map(g =>
      `<div class="entropy-genre-tag">${g.genre}<span class="count">×${g.count}</span></div>`
    ).join('');
  }
}

function renderMoodProfile(mood) {
  const canvas = document.getElementById('mood-chart');
  if (!canvas) return;
  if (window.moodChartInstance) window.moodChartInstance.destroy();

  const hours = Object.keys(mood.hourlyMood).map(Number).sort((a, b) => a - b);
  const valences = hours.map(h => mood.hourlyMood[h].valence);
  const energies = hours.map(h => mood.hourlyMood[h].energy);

  if (typeof window.Chart !== 'undefined') {
    window.moodChartInstance = new Chart(canvas, {
      type: 'line',
      data: {
        labels: hours.map(h => `${h}:00`),
        datasets: [
          { label: 'Valence', data: valences, borderColor: 'rgba(0,212,255,0.8)', backgroundColor: 'rgba(0,212,255,0.1)', fill: true, tension: 0.4, pointRadius: 3 },
          { label: 'Energy', data: energies, borderColor: 'rgba(255,48,64,0.8)', backgroundColor: 'rgba(255,48,64,0.1)', fill: true, tension: 0.4, pointRadius: 3 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#6b7f96', font: { size: 10 } } } },
        scales: {
          y: { beginAtZero: true, max: 1, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#5a5a7a', font: { size: 10 } } },
          x: { grid: { display: false }, ticks: { color: '#5a5a7a', font: { size: 10 }, maxTicksLimit: 12 } }
        }
      }
    });
  }

  const insights = document.getElementById('mood-insights');
  if (insights) {
    insights.innerHTML = mood.insights.map(i => `<div class="mood-insight">${i}</div>`).join('');
  }
}

function onRecencyHalfLifeChange() {
  const halfLife = parseInt(document.getElementById('recency-half-life')?.value || 14);
  const recency = getRecencyWeightedStats(halfLife);
  renderRecencyWeighted(recency);
}

function initDynamicUI() {
  setupDynamicTabs();
  setTimeout(() => { try { showDynamicSection('rolling'); } catch (e) {} }, 600);
}
