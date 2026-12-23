// juzzy79 Last.fm — Rolling Intelligence UI
// Rendering functions for windowed stats, trends, sessions

// 1. Main Dashboard Renderer
function renderRollingDashboard() {
  if (!_rollingCache) return;

  var d = _rollingCache;
  document.getElementById('rolling-loading').style.display = 'none';
  document.getElementById('rolling-content').style.display = 'block';

  renderNarrative(d.narrative);
  renderRollingToplist('rolling-7d-content', d.toplists7d, 7);
  renderRollingToplist('rolling-30d-content', d.toplists30d, 30);
  renderWeeklyTrends(d.trends);
  renderNewToRotation(d.newToRotation);
  renderSessionPulse(d.sessions);
  renderCommuteProfile(d.commute);
}

// 3. Narrative Banner
function renderNarrative(narrative) {
  var el = document.getElementById('rolling-narrative');
  if (!el) return;

  var icons = ['\uD83C\uDFB5', '\uD83D\uDD25', '\uD83C\uDFA7', '\u26A1', '\uD83C\uDFB6'];
  var icon = icons[Math.floor(Math.random() * icons.length)];

  el.innerHTML = '<div class="rolling-narrative-inner">' +
    '<div class="rolling-narrative-icon">' + icon + '</div>' +
    '<div class="rolling-narrative-body">' +
      '<div class="rolling-narrative-title">This Week in Music</div>' +
      '<div class="rolling-narrative-text">' + narrative.summary + '</div>' +
    '</div>' +
  '</div>';
}

// 4. Rolling Toplist (shared for 7d and 30d)
function renderRollingToplist(containerId, data, days) {
  var el = document.getElementById(containerId);
  if (!el) return;

  if (!data.artists.length) {
    el.innerHTML = '<div class="rolling-empty">No data for this period</div>';
    return;
  }

  var maxA = data.artists[0].plays || 1;
  var maxT = data.tracks[0] ? data.tracks[0].plays : 1;

  el.innerHTML = '<div class="rolling-toplists">' +
    '<div class="rolling-tlist-col">' +
      '<div class="rolling-tlist-label">Top Artists</div>' +
      data.artists.map(function(a, i) {
        var pct = (a.plays / maxA * 100).toFixed(0);
        return '<div class="rolling-tlist-item">' +
          '<span class="rolling-tlist-rank">' + (i + 1) + '</span>' +
          '<span class="rolling-tlist-name">' + a.name + '</span>' +
          '<span class="rolling-tlist-bar-wrap"><span class="rolling-tlist-bar" style="width:' + pct + '%"></span></span>' +
          '<span class="rolling-tlist-val">' + a.plays + '</span>' +
        '</div>';
      }).join('') +
    '</div>' +
    '<div class="rolling-tlist-col">' +
      '<div class="rolling-tlist-label">Top Tracks</div>' +
      data.tracks.map(function(t, i) {
        var pct = (t.plays / maxT * 100).toFixed(0);
        return '<div class="rolling-tlist-item">' +
          '<span class="rolling-tlist-rank">' + (i + 1) + '</span>' +
          '<span class="rolling-tlist-name"><span class="rolling-track-name">' + t.track + '</span><span class="rolling-artist-name">' + t.artist + '</span></span>' +
          '<span class="rolling-tlist-bar-wrap"><span class="rolling-tlist-bar" style="width:' + pct + '%"></span></span>' +
          '<span class="rolling-tlist-val">' + t.plays + '</span>' +
        '</div>';
      }).join('') +
    '</div>' +
  '</div>';
}

// 5. Weekly Trends (rising / falling / steady + hottest track)
function renderWeeklyTrends(trends) {
  var el = document.getElementById('rolling-trends-content');
  if (!el) return;

  if (!trends.rising.length && !trends.falling.length) {
    el.innerHTML = '<div class="rolling-empty">Insufficient data for weekly comparison</div>';
    return;
  }

  var html = '';

  // Hottest track
  if (trends.hottestTrack) {
    html += '<div class="rolling-hottest-track">' +
      '<span class="rolling-hot-label">Hottest Track</span>' +
      '<span class="rolling-hot-name">\u201C' + trends.hottestTrack + '\u201D</span>' +
      '<span class="rolling-hot-artist">' + trends.hottestArtist + '</span>' +
      '<span class="rolling-hot-vel">' + trends.hottestVelocity + ' plays/day</span>' +
    '</div>';
  }

  // Rising
  if (trends.rising.length) {
    html += '<div class="rolling-trend-section">' +
      '<div class="rolling-trend-header rising">\u2191 Rising</div>';
    trends.rising.slice(0, 5).forEach(function(r) {
      var label = r.lastWeek === 0 ? 'NEW' : '+' + r.change + '%';
      html += '<div class="rolling-trend-row">' +
        '<span class="rolling-trend-name">' + r.artist + '</span>' +
        '<span class="rolling-trend-bar-wrap"><span class="rolling-trend-bar rising" style="width:' + Math.min(100, Math.abs(r.change)) + '%"></span></span>' +
        '<span class="rolling-trend-chg up">' + label + '</span>' +
        '<span class="rolling-trend-nums">' + r.thisWeek + ' / ' + r.lastWeek + '</span>' +
      '</div>';
    });
    html += '</div>';
  }

  // Falling
  if (trends.falling.length) {
    html += '<div class="rolling-trend-section">' +
      '<div class="rolling-trend-header falling">\u2193 Falling</div>';
    trends.falling.slice(0, 5).forEach(function(r) {
      html += '<div class="rolling-trend-row">' +
        '<span class="rolling-trend-name">' + r.artist + '</span>' +
        '<span class="rolling-trend-bar-wrap"><span class="rolling-trend-bar falling" style="width:' + Math.min(100, Math.abs(r.change)) + '%"></span></span>' +
        '<span class="rolling-trend-chg down">' + r.change + '%</span>' +
        '<span class="rolling-trend-nums">' + r.thisWeek + ' / ' + r.lastWeek + '</span>' +
      '</div>';
    });
    html += '</div>';
  }

  // Steady (compact)
  if (trends.steady.length) {
    html += '<div class="rolling-trend-section compact">' +
      '<div class="rolling-trend-header steady">\u2192 Steady</div>' +
      '<div class="rolling-steady-list">' +
      trends.steady.map(function(r) {
        return '<span class="rolling-steady-item">' + r.artist + '</span>';
      }).join(', ') +
      '</div></div>';
  }

  el.innerHTML = html;
}

// 6. New to Rotation
function renderNewToRotation(newRot) {
  var el = document.getElementById('rolling-new-content');
  if (!el) return;

  if (!newRot.artists.length && !newRot.tracks.length) {
    el.innerHTML = '<div class="rolling-empty">No new artists or tracks this month</div>';
    return;
  }

  var html = '';
  if (newRot.artists.length) {
    html += '<div class="rolling-new-section">' +
      '<div class="rolling-tlist-label">New Artists</div>';
    newRot.artists.forEach(function(a) {
      html += '<div class="rolling-new-row">' +
        '<span class="rolling-new-badge">NEW</span>' +
        '<span class="rolling-new-name">' + a.name + '</span>' +
        '<span class="rolling-new-plays">' + a.plays + ' plays</span>' +
      '</div>';
    });
    html += '</div>';
  }

  if (newRot.tracks.length) {
    html += '<div class="rolling-new-section" style="margin-top:12px">' +
      '<div class="rolling-tlist-label">New Tracks</div>';
    newRot.tracks.forEach(function(t) {
      html += '<div class="rolling-new-row">' +
        '<span class="rolling-new-badge">NEW</span>' +
        '<span class="rolling-new-name">' + t.track + '</span>' +
        '<span class="rolling-new-plays">' + t.artist + ' \u00B7 ' + t.plays + ' plays</span>' +
      '</div>';
    });
    html += '</div>';
  }

  el.innerHTML = html;
}

// 7. Session Pulse
function renderSessionPulse(sessions) {
  var el = document.getElementById('rolling-session-content');
  if (!el) return;

  if (!sessions.totalSessions) {
    el.innerHTML = '<div class="rolling-empty">No session data available</div>';
    return;
  }

  var types = sessions.sessionTypes;
  var total = types.binge + types.repeatHeavy + types.variety + types.focused + types.loop;

  var html = '<div class="rolling-session-grid">';

  // Repeat rate ring
  html += '<div class="rolling-session-ring-wrap">' +
    '<div class="rolling-ring">' +
      '<svg viewBox="0 0 100 100" style="width:80px;height:80px">' +
        '<circle cx="50" cy="50" r="36" fill="none" stroke="var(--border)" stroke-width="6"/>' +
        '<circle cx="50" cy="50" r="36" fill="none" stroke="var(--cyan)" stroke-width="6" stroke-linecap="round" stroke-dasharray="226.2" stroke-dashoffset="' + (226.2 - (sessions.overallRepeatRate / 100) * 226.2) + '" transform="rotate(-90 50 50)"/>' +
      '</svg>' +
      '<div class="rolling-ring-val">' + sessions.overallRepeatRate + '%</div>' +
    '</div>' +
    '<div class="rolling-ring-label">Repeat Rate</div>' +
  '</div>';

  // Session type breakdown
  html += '<div class="rolling-session-breakdown">' +
    '<div class="rolling-tlist-label">Session Types</div>';
  var typeInfo = [
    { key: 'binge', label: 'Binges', color: 'var(--red)' },
    { key: 'repeatHeavy', label: 'Repeat Heavy', color: 'var(--gold)' },
    { key: 'variety', label: 'Variety Mix', color: 'var(--green)' },
    { key: 'focused', label: 'Focused', color: 'var(--cyan)' },
    { key: 'loop', label: 'Loops', color: '#a78bfa' }
  ];
  typeInfo.forEach(function(ti) {
    var count = types[ti.key] || 0;
    var pct = total > 0 ? Math.round((count / total) * 100) : 0;
    html += '<div class="rolling-session-type">' +
      '<span class="rolling-session-dot" style="background:' + ti.color + '"></span>' +
      '<span class="rolling-session-label">' + ti.label + '</span>' +
      '<span class="rolling-session-bar-wrap"><span class="rolling-session-bar" style="width:' + pct + '%;background:' + ti.color + '"></span></span>' +
      '<span class="rolling-session-count">' + count + '</span>' +
    '</div>';
  });
  html += '</div>';

  // Most looped tracks
  if (sessions.mostLooped.length) {
    html += '<div class="rolling-session-looped">' +
      '<div class="rolling-tlist-label">Most Looped</div>';
    sessions.mostLooped.slice(0, 4).forEach(function(l) {
      html += '<div class="rolling-looped-row">' +
        '<span class="rolling-looped-name">' + l.name + '</span>' +
        '<span class="rolling-looped-count">' + l.sessions + ' session' + (l.sessions > 1 ? 's' : '') + '</span>' +
      '</div>';
    });
    html += '</div>';
  }

  html += '</div>';

  // Recent session details
  if (sessions.sessionDetails.length) {
    html += '<div class="rolling-session-details">' +
      '<div class="rolling-tlist-label" style="margin-bottom:8px">Recent Sessions</div>';
    sessions.sessionDetails.slice(0, 5).forEach(function(sd) {
      var colorMap = { binge: 'var(--red)', repeatHeavy: 'var(--gold)', variety: 'var(--green)', focused: 'var(--cyan)', loop: '#a78bfa' };
      html += '<div class="rolling-session-detail" style="border-left-color:' + (colorMap[sd.type] || 'var(--text-dim)') + '">' +
        '<span class="rolling-sd-label">' + sd.type.charAt(0).toUpperCase() + sd.type.slice(1) + '</span>' +
        '<span class="rolling-sd-desc">' + sd.desc + '</span>' +
        '<span class="rolling-sd-meta">' + sd.length + ' tracks \u00B7 ' + sd.repeatRate + '% repeats</span>' +
      '</div>';
    });
    html += '</div>';
  }

  el.innerHTML = html;
}

// 8. Commute Profile
function renderCommuteProfile(commute) {
  var el = document.getElementById('rolling-commute-content');
  if (!el) return;

  if (!commute.total90d) {
    el.innerHTML = '<div class="rolling-empty">No commute data available</div>';
    return;
  }

  var html = '<div class="rolling-commute-grid">';

  // Morning
  html += '<div class="rolling-commute-block">' +
    '<div class="rolling-commute-icon">\u2600\uFE0F</div>' +
    '<div class="rolling-commute-title">Morning</div>' +
    '<div class="rolling-commute-hours">6\u20139 AM</div>' +
    '<div class="rolling-commute-bar-wrap"><div class="rolling-commute-bar" style="width:' + commute.morning.pct + '%;background:linear-gradient(90deg,var(--gold),var(--red))"></div></div>' +
    '<div class="rolling-commute-pct">' + commute.morning.pct + '% of plays</div>';
  if (commute.morning.topArtists.length) {
    html += '<div class="rolling-commute-artists">' +
      commute.morning.topArtists.slice(0, 3).map(function(a) { return a.name; }).join(', ') +
    '</div>';
  }
  html += '</div>';

  // Evening
  html += '<div class="rolling-commute-block">' +
    '<div class="rolling-commute-icon">\uD83C\uDF19</div>' +
    '<div class="rolling-commute-title">Evening</div>' +
    '<div class="rolling-commute-hours">4\u20137 PM</div>' +
    '<div class="rolling-commute-bar-wrap"><div class="rolling-commute-bar" style="width:' + commute.evening.pct + '%;background:linear-gradient(90deg,var(--cyan),#a78bfa)"></div></div>' +
    '<div class="rolling-commute-pct">' + commute.evening.pct + '% of plays</div>';
  if (commute.evening.topArtists.length) {
    html += '<div class="rolling-commute-artists">' +
      commute.evening.topArtists.slice(0, 3).map(function(a) { return a.name; }).join(', ') +
    '</div>';
  }
  html += '</div>';

  // Peak day
  if (commute.peakDay) {
    html += '<div class="rolling-commute-peak">' +
      '<div class="rolling-tlist-label">Peak Listening Day</div>' +
      '<div class="rolling-peak-day-name">' + commute.peakDay.name + '</div>' +
      '<div class="rolling-peak-day-plays">' + commute.peakDay.plays.toLocaleString() + ' plays</div>' +
      (commute.isWeekendWarrior ? '<div class="rolling-peak-badge">Weekend Warrior</div>' : '') +
    '</div>';
  }

  html += '</div>';

  el.innerHTML = html;
}

// Init — click handling is done via setupDynamicTabs in dynamic_ui.js
function initRollingUI() {}
