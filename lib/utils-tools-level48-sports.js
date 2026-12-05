/**
 * utils-tools-level48-sports.js -- SPORTS LIVE DATA
 *
 * Live scores, schedules, standings and event data using free no-key
 * upstreams:
 *  - ESPN public JSON API (scoreboard/standings, no key required)
 *  - TheSportsDB v1 free tier (test key "123" baked in, free events data)
 *
 * METADATA ONLY -- no trading, betting, or fund movement.
 */
'use strict';

var https = require('https');
var L48_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L48_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// -- Tool Definitions --------------------------------------------------------
add('sports_live_scoreboard', '[SPORTS] Live scoreboard for a league (ESPN). Supported slugs: nba, nhl, mlb, nfl, eng.1 (EPL), espn slug forms like basketball/nba',
  { sport: { type: 'string', default: 'basketball/nba', description: 'ESPN sport/league slug, e.g. basketball/nba, soccer/eng.1, hockey/nhl' } },
  [], 0.05);

add('sports_schedule_lookup', '[SPORTS] Game schedule for a date (ESPN scoreboard?dates=)',
  { sport: { type: 'string', default: 'basketball/nba' }, date: { type: 'string', description: 'YYYYMMDD, e.g. 20261205' } },
  ['date'], 0.05);

add('sports_team_standings', '[SPORTS] League standings table (ESPN v2): NBA, EPL (eng.1), NHL',
  { league: { type: 'string', default: 'nba', description: 'nba | nhl | eng.1' } },
  [], 0.10);

add('sports_game_boxscore', '[SPORTS] Single game detail via ESPN scoreboard id filter',
  { sport: { type: 'string', default: 'basketball/nba' }, event_id: { type: 'string', description: 'ESPN event id (from scoreboard)' } },
  ['event_id'], 0.10);

add('sports_events_recent', '[SPORTS] Completed/in-progress games over the last N days for a league (ESPN scoreboard by date)',
  { sport: { type: 'string', default: 'basketball/nba', description: 'ESPN sport/league slug, e.g. basketball/nba, soccer/eng.1, hockey/nhl' },
    days: { type: 'integer', default: 3, description: 'look-back window in days (1-4)' } },
  [], 0.10);

add('sports_events_upcoming', '[SPORTS] Games scheduled for the next N days for a league (ESPN scoreboard by date)',
  { sport: { type: 'string', default: 'soccer/eng.1', description: 'ESPN sport/league slug, e.g. basketball/nba, soccer/eng.1, hockey/nhl' },
    days: { type: 'integer', default: 3, description: 'forward window in days (1-4)' } },
  [], 0.10);

add('sports_sport_digest', '[SPORTS] Multi-league digest: NBA + EPL + NHL live scoreboards in one call (premium composite)',
  {}, [], 0.25);

add('sports_league_routine', '[SPORTS] League routine pack: standings + next events digest for one league (premium composite)',
  { league: { type: 'string', default: 'nba', description: 'nba | nhl | eng.1' } },
  [], 0.20);

// -- HTTP helpers ------------------------------------------------------------
var _cache = {};

function getJson(url, cb, _retried) {
  var cacheKey = url;
  if (_cache[cacheKey] && Date.now() - _cache[cacheKey].ts < 60000) {
    return cb(null, _cache[cacheKey].data);
  }
  function doFetch() {
    https.get(url, { timeout: 15000, headers: { 'User-Agent': 'AutoTaskerHub/1.0' } }, function(res) {
      var body = '';
      res.on('data', function(chunk) { body += chunk; });
      res.on('end', function() {
        try {
          var data = JSON.parse(body);
          _cache[cacheKey] = { ts: Date.now(), data: data };
          cb(null, data);
        } catch (e) {
          if (!_retried && body.length > 0) { setTimeout(function() { doFetch(); }, 500); }
          else { cb(new Error('bad JSON from ' + url + ': ' + body.slice(0, 120)), null); }
        }
      });
    }).on('error', function(err) {
      if (!_retried) { setTimeout(function() { doFetch(); }, 500); } else { cb(err, null); }
    });
  }
  doFetch();
}

function espnScoreboard(sport, cb) {
  getJson('https://site.api.espn.com/apis/site/v2/sports/' + sport + '/scoreboard', cb);
}

function compactScoreboard(j) {
  var out = [];
  var lists = [];
  if (Array.isArray(j.events)) lists.push(j.events);
  (j.leagues || []).forEach(function(lg) { if (Array.isArray(lg.events)) lists.push(lg.events); });
  lists.forEach(function(evts) {
    evts.forEach(function(ev) {
      (ev.competitions || []).forEach(function(comp) {
        var home = comp.home ? comp.home.name : null;
        var away = comp.away ? comp.away.name : null;
        var homeScore = comp.home && comp.home.score ? comp.home.score.value : null;
        var awayScore = comp.away && comp.away.score ? comp.away.score.value : null;
        out.push({
          event_id: ev.id, name: ev.name, date: ev.date,
          status: comp.status && comp.status.type && comp.status.type.state,
          home: home, home_score: homeScore, away: away, away_score: awayScore
        });
      });
    });
  });
  return out;
}

function espnStandings(league, cb) {
  var path = league === 'eng.1'
    ? 'https://site.api.espn.com/apis/v2/sports/soccer/eng.1/standings'
    : 'https://site.api.espn.com/apis/v2/sports/' + (league === 'nhl' ? 'hockey/nhl' : 'basketball/nba') + '/standings';
  getJson(path, cb);
}

function compactStandings(j, league) {
  var rows = [];
  (j.children || []).forEach(function(conf) {
    var entries = (conf.standings && conf.standings.entries) || [];
    entries.forEach(function(e, i) {
      var team = e.team && e.team.displayName ? e.team.displayName : (e.team && e.team.abbreviation ? e.team.abbreviation : '?');
      var stats = {};
      ((e.stats && e.stats.teamDisplayStats) || []).forEach(function(s) {
        if (s.name === 'rank') stats.rank = s.value;
        if (s.name === 'wins') stats.wins = s.value;
        if (s.name === 'losses') stats.losses = s.value;
        if (s.name === 'points') stats.points = s.value;
        if (s.name === 'goalsFor') stats.gf = s.value;
        if (s.name === 'goalsAgainst') stats.ga = s.value;
      });
      rows.push({ conf: conf.name, pos: i + 1, team: team, stats: stats });
    });
  });
  return rows;
}

function espnDay(sport, yyyymmdd, cb) {
  getJson('https://site.api.espn.com/apis/site/v2/sports/' + sport + '/scoreboard?dates=' + yyyymmdd, cb);
}

function dateWindow(offsetDays, count) {
  var out = [];
  for (var i = 0; i < count; i++) {
    var d = new Date(Date.now() + (offsetDays + i) * 86400000);
    out.push(String(d.getUTCFullYear()) + ('0' + (d.getUTCMonth() + 1)).slice(-2) + ('0' + d.getUTCDate()).slice(-2));
  }
  return out;
}

function collectDays(sport, baseOffset, count, cb) {
  var wins = dateWindow(baseOffset, count);
  var results = [];
  var done = 0;
  function fin() {
    results.sort(function(a, b) { return a.date < b.date ? -1 : 1; });
    cb(null, results);
  }
  wins.forEach(function(dt) {
    espnDay(sport, dt, function(err, data) {
      if (err || !data) { if (++done === wins.length) fin(); return; }
      results.push({ date: dt, games: compactScoreboard(data) });
      if (++done === wins.length) fin();
    });
  });
}

// -- Handler Table -----------------------------------------------------------
var RUN_L48_TABLE = {};

RUN_L48_TABLE.sports_live_scoreboard = async function(a) {
  var sport = a.sport || 'basketball/nba';
  return new Promise(function(resolve) {
    espnScoreboard(sport, function(err, data) {
      if (err || !data) return resolve({ tool: 'sports_live_scoreboard', error: String(err || 'no data'), fallback: true });
      var games = compactScoreboard(data);
      resolve({ tool: 'sports_live_scoreboard', sport: sport, games: games, count: games.length, source: 'espn', ts: new Date().toISOString() });
    });
  });
};

RUN_L48_TABLE.sports_schedule_lookup = async function(a) {
  var sport = a.sport || 'basketball/nba';
  var date = a.date;
  return new Promise(function(resolve) {
    getJson('https://site.api.espn.com/apis/site/v2/sports/' + sport + '/scoreboard?dates=' + date, function(err, data) {
      if (err || !data) return resolve({ tool: 'sports_schedule_lookup', error: String(err || 'no data'), fallback: true });
      var games = compactScoreboard(data);
      resolve({ tool: 'sports_schedule_lookup', sport: sport, date: date, games: games, count: games.length, source: 'espn', ts: new Date().toISOString() });
    });
  });
};

RUN_L48_TABLE.sports_team_standings = async function(a) {
  var league = a.league || 'nba';
  return new Promise(function(resolve) {
    espnStandings(league, function(err, data) {
      if (err || !data) return resolve({ tool: 'sports_team_standings', error: String(err || 'no data'), fallback: true });
      var rows = compactStandings(data, league);
      resolve({ tool: 'sports_team_standings', league: league, standings: rows, count: rows.length, source: 'espn', ts: new Date().toISOString() });
    });
  });
};

RUN_L48_TABLE.sports_game_boxscore = async function(a) {
  var sport = a.sport || 'basketball/nba';
  return new Promise(function(resolve) {
    getJson('https://site.api.espn.com/apis/site/v2/sports/' + sport + '/scoreboard?id=' + a.event_id, function(err, data) {
      if (err || !data) return resolve({ tool: 'sports_game_boxscore', error: String(err || 'no data'), fallback: true });
      var games = compactScoreboard(data);
      resolve({ tool: 'sports_game_boxscore', sport: sport, event_id: a.event_id, games: games, source: 'espn', ts: new Date().toISOString() });
    });
  });
};

RUN_L48_TABLE.sports_events_recent = async function(a) {
  var sport = a.sport || 'basketball/nba';
  var days = Math.max(1, Math.min(4, a.days || 3));
  return new Promise(function(resolve) {
    collectDays(sport, -days, days + 1, function(err, daysRows) {
      if (err) return resolve({ tool: 'sports_events_recent', error: String(err), fallback: true });
      var games = [];
      daysRows.forEach(function(row) { games = games.concat(row.games); });
      resolve({ tool: 'sports_events_recent', sport: sport, window_days: days, games: games, count: games.length, source: 'espn', ts: new Date().toISOString() });
    });
  });
};

RUN_L48_TABLE.sports_events_upcoming = async function(a) {
  var sport = a.sport || 'soccer/eng.1';
  var days = Math.max(1, Math.min(4, a.days || 3));
  return new Promise(function(resolve) {
    collectDays(sport, 1, days, function(err, daysRows) {
      if (err) return resolve({ tool: 'sports_events_upcoming', error: String(err), fallback: true });
      var games = [];
      daysRows.forEach(function(row) { games = games.concat(row.games); });
      resolve({ tool: 'sports_events_upcoming', sport: sport, window_days: days, games: games, count: games.length, source: 'espn', ts: new Date().toISOString() });
    });
  });
};

RUN_L48_TABLE.sports_sport_digest = async function() {
  return new Promise(function(resolve) {
    var done = 0;
    var out = { nba: null, epl: null, nhl: null };
    function one(key, sport) {
      espnScoreboard(sport, function(err, data) {
        out[key] = err ? { error: String(err) } : compactScoreboard(data);
        if (++done === 3) {
          resolve({ tool: 'sports_sport_digest', nba_games: out.nba, epl_games: out.epl, nhl_games: out.nhl, source: 'espn', ts: new Date().toISOString() });
        }
      });
    }
    one('nba', 'basketball/nba');
    one('epl', 'soccer/eng.1');
    one('nhl', 'hockey/nhl');
  });
};

RUN_L48_TABLE.sports_league_routine = async function(a) {
  var league = a.league || 'nba';
  var sport = league === 'eng.1' ? 'soccer/eng.1' : (league === 'nhl' ? 'hockey/nhl' : 'basketball/nba');
  return new Promise(function(resolve) {
    espnStandings(league, function(err1, stand) {
      espnScoreboard(sport, function(err2, board) {
        var standings = err1 ? null : compactStandings(stand, league);
        var live = err2 ? null : compactScoreboard(board);
        resolve({ tool: 'sports_league_routine', league: league, standings: standings, live_games: live,
                  source: 'espn', ts: new Date().toISOString() });
      });
    });
  });
};

// -- Export ------------------------------------------------------------------
function runL48(name, args) {
  var fn = RUN_L48_TABLE[name];
  if (!fn) throw new Error('unknown level48 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L48_TOOLS: L48_TOOLS,
  runL48: runL48,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L48_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.05, atomic: Math.round((t._price || 0.05) * 1e6) }; });
    return m;
  })()
};

console.log('[level48-sports] loaded', L48_TOOLS.length, 'tools');
