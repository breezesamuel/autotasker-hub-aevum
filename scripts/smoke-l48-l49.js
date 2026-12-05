var m48 = require('./lib/utils-tools-level48-sports');
var m49 = require('./lib/utils-tools-level49-weather');
var tests = [
  ['L48 scoreboard nhl', m48.runL48('sports_live_scoreboard', { sport: 'hockey/nhl' }), function (r) { return (r.count || 0) + ' games ' + (r.error || ''); }],
  ['L48 standings epl', m48.runL48('sports_team_standings', { league: 'eng.1' }), function (r) { return (r.count || 0) + ' rows ' + (r.error || ''); }],
  ['L48 digest', m48.runL48('sports_sport_digest', {}), function (r) { return 'nba=' + ((r.nba_games || []).length) + ' epl=' + ((r.epl_games || []).length) + ' nhl=' + ((r.nhl_games || []).length); }],
  ['L48 recent nba', m48.runL48('sports_events_recent', { sport: 'basketball/nba', days: 3 }), function (r) { return (r.count || 0) + ' games ' + (r.error || ''); }],
  ['L48 upcoming epl', m48.runL48('sports_events_upcoming', { sport: 'soccer/eng.1', days: 3 }), function (r) { return (r.count || 0) + ' games ' + (r.error || ''); }],
  ['L49 fx lookup', m49.runL49('fx_rate_lookup', { currencies: ['CNY', 'EUR', 'JPY'] }), function (r) { return JSON.stringify(r.rates || r.error); }],
  ['L49 fx convert', m49.runL49('fx_pair_convert', { amount: 100, from: 'USD', to: 'CNY' }), function (r) { return r.converted + ' ' + r.to + ' @' + r.rate + ' ' + (r.error || ''); }],
  ['L49 aqi', m49.runL49('weather_aqi_check', { latitude: 31.2, longitude: 121.4 }), function (r) { return JSON.stringify(r).slice(0, 140); }],
  ['L49 risk', m49.runL49('weather_risk_flags', { latitude: 39.9, longitude: 116.4, days: 5 }), function (r) { return (r.count || 0) + ' flags ' + (r.error || ''); }],
  ['L49 geocode', m49.runL49('weather_geocode', { place: 'Tokyo' }), function (r) { return r.results[0] ? r.results[0].name + ' ' + r.results[0].lat + ',' + r.results[0].lon : JSON.stringify(r).slice(0, 80); }]
];
var n = 0;
tests.forEach(function (t) {
  t[1].then(function (r) {
    console.log(t[0] + ': ' + (typeof t[2] === 'function' ? t[2](r) : JSON.stringify(r).slice(0, 120)));
    if (++n === tests.length) process.exit(0);
  });
});
setTimeout(function () { console.log('TIMEOUT settled ' + n + '/' + tests.length); process.exit(1); }, 50000);
