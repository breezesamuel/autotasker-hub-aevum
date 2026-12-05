/**
 * utils-tools-level49-weather.js -- WEATHER, AIR & FX DATA
 *
 * Free no-key upstreams:
 *  - Open-Meteo (forecast, geocoding, air quality -- no key required)
 *  - ExchangeRate-API v6 free tier (fx rates, no key required, daily updates)
 *
 * METADATA ONLY -- no trading or fund movement.
 */
'use strict';

var https = require('https');
var L49_TOOLS = [];

function add(name, desc, props, required, price) {
  var obj = { type: 'object', properties: props || {} };
  if (required) obj.required = required;
  L49_TOOLS.push({ name: name, description: desc + ' ($' + price.toFixed(2) + ' USDC/call)', inputSchema: obj, _price: price });
}

// -- Tool Definitions --------------------------------------------------------
add('weather_current', '[WEATHER] Current conditions (temp, humidity, wind) at a latitude/longitude (Open-Meteo)',
  { latitude: { type: 'number' }, longitude: { type: 'number' } },
  ['latitude', 'longitude'], 0.02);

add('weather_forecast', '[WEATHER] Daily forecast 1-14 days: high/low, weathercode, precipitation probability, max wind (Open-Meteo)',
  { latitude: { type: 'number' }, longitude: { type: 'number' }, days: { type: 'integer', default: 7, description: '1-14' } },
  ['latitude', 'longitude'], 0.05);

add('weather_geocode', '[WEATHER] Resolve a place name to lat/lon + population (Open-Meteo geocoding)',
  { place: { type: 'string', description: 'Place name, e.g. "Beijing"' }, count: { type: 'integer', default: 5 } },
  ['place'], 0.02);

add('weather_aqi_check', '[WEATHER] Current air quality: PM10, ozone, NO2, SO2, CO at a lat/lon (Open-Meteo AQ)',
  { latitude: { type: 'number' }, longitude: { type: 'number' } },
  ['latitude', 'longitude'], 0.05);

add('weather_risk_flags', '[WEATHER] Risk flags for a location: heavy-rain, high-wind, heat, cold, poor-air quality (composite of forecast + AQ)',
  { latitude: { type: 'number' }, longitude: { type: 'number' }, days: { type: 'integer', default: 3, description: 'horizon 1-14' } },
  ['latitude', 'longitude'], 0.10);

add('city_climate_brief', '[WEATHER] City climate brief: geocode + current + N-day forecast + air quality in one call (premium composite)',
  { place: { type: 'string', description: 'City name, e.g. "Berlin"' }, days: { type: 'integer', default: 7 } },
  ['place'], 0.15);

add('fx_rate_lookup', '[FX] Live currency rates vs a base currency (ExchangeRate-API daily feed, free)',
  { base: { type: 'string', default: 'USD' }, currencies: { type: 'array', items: { type: 'string' }, description: 'e.g. ["EUR","CNY","JPY","HKD"]' } },
  [], 0.02);

add('fx_pair_convert', '[FX] Convert an amount between two currencies using the daily free FX feed',
  { amount: { type: 'number' }, from: { type: 'string', default: 'USD' }, to: { type: 'string', default: 'CNY' } },
  ['amount'], 0.05);

// -- HTTP helpers ------------------------------------------------------------
var _cache = {};

function getJson(url, cb, _retried) {
  if (_cache[url] && Date.now() - _cache[url].ts < 120000) {
    return cb(null, _cache[url].data);
  }
  function doFetch() {
    https.get(url, { timeout: 15000, headers: { 'User-Agent': 'AutoTaskerHub/1.0' } }, function(res) {
      var body = '';
      res.on('data', function(chunk) { body += chunk; });
      res.on('end', function() {
        try {
          var data = JSON.parse(body);
          _cache[url] = { ts: Date.now(), data: data };
          cb(null, data);
        } catch (e) {
          if (!_retried && body.length > 0) {
            setTimeout(function() { doFetch(); }, 500);
          } else {
            cb(new Error('bad JSON from ' + url + ': ' + body.slice(0, 120)), null);
          }
        }
      });
    }).on('error', function(err) {
      if (!_retried) { setTimeout(function() { doFetch(); }, 500); } else { cb(err, null); }
    });
  }
  doFetch();
}

function omForecast(lat, lon, days, cb) {
  var d = Math.max(1, Math.min(14, days || 7));
  var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
    '&current=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&timezone=UTC&forecast_days=' + d;
  getJson(url, cb);
}

function omAir(lat, lon, cb) {
  getJson('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + lat + '&longitude=' + lon +
    '&current=carbon_monoxide,nitrogen_dioxide,ozone,sulphur_dioxide,pm10&timezone=UTC', cb);
}

function omGeo(place, count, cb) {
  getJson('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(place) + '&count=' + (count || 5), cb);
}

function fxRates(cb) {
  // Race two free sources: ExchangeRate-API daily feed + jsDelivr currency CDN.
  var settled = false;
  function done(err, data) {
    if (settled) return;
    settled = true;
    cb(err, data);
  }
  getJson('https://open.er-api.com/v6/latest/USD', function(err, data) {
    if (!err && data && data.rates) return done(null, data);
    // Primary failed; wait for the alternate result (or report the primary error).
    getJson('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json', function(err2, alt) {
      if (err2 || !alt) return done(err || err2, null);
      var node = alt.usd || alt.USD;
      var rates = {};
      var raw = node ? node.rates : {};
      Object.keys(raw).forEach(function(k) { rates[k.toUpperCase()] = raw[k]; });
      rates.USD = 1;
      done(null, { time_last_update_utc: node ? node.last_updated : null, rates: rates });
    });
  });
}

var WMO = { 0: 'clear', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'depositing rime fog',
            51: 'light drizzle', 53: 'moderate drizzle', 55: 'dense drizzle', 61: 'light rain', 63: 'moderate rain', 65: 'heavy rain',
            71: 'light snow', 73: 'moderate snow', 75: 'heavy snow', 80: 'light showers', 81: 'moderate showers', 82: 'violent showers',
            95: 'thunderstorm', 96: 'thunderstorm w/ small hail', 99: 'thunderstorm w/ heavy hail' };

// -- Handler Table -----------------------------------------------------------
var RUN_L49_TABLE = {};

RUN_L49_TABLE.weather_current = async function(a) {
  return new Promise(function(resolve) {
    omForecast(a.latitude, a.longitude, 1, function(err, data) {
      if (err || !data) return resolve({ tool: 'weather_current', error: String(err || 'no data'), fallback: true });
      resolve({ tool: 'weather_current', lat: a.latitude, lon: a.longitude,
                temp_c: data.current.temperature_2m, humidity_pct: data.current.relative_humidity_2m,
                wind_kmh: data.current.wind_speed_10m, source: 'open-meteo', ts: new Date().toISOString() });
    });
  });
};

RUN_L49_TABLE.weather_forecast = async function(a) {
  var days = Math.max(1, Math.min(14, a.days || 7));
  return new Promise(function(resolve) {
    omForecast(a.latitude, a.longitude, days, function(err, data) {
      if (err || !data) return resolve({ tool: 'weather_forecast', error: String(err || 'no data'), fallback: true });
      var d = data.daily;
      var rows = (d.time || []).map(function(t, i) {
        return { date: t, high_c: d.temperature_2m_max[i], low_c: d.temperature_2m_min[i],
                 precip_pct: d.precipitation_probability_max && d.precipitation_probability_max[i],
                 max_wind_kmh: d.wind_speed_10m_max && d.wind_speed_10m_max[i],
                 condition: WMO[d.weathercode[i]] || d.weathercode[i] };
      });
      resolve({ tool: 'weather_forecast', lat: a.latitude, lon: a.longitude, days: days, forecast: rows, source: 'open-meteo', ts: new Date().toISOString() });
    });
  });
};

RUN_L49_TABLE.weather_geocode = async function(a) {
  return new Promise(function(resolve) {
    omGeo(a.place, a.count, function(err, data) {
      if (err || !data) return resolve({ tool: 'weather_geocode', error: String(err || 'no data'), fallback: true });
      var places = (data.results || []).map(function(r) {
        return { name: r.name, admin1: r.admin1 || null, country: r.country, lat: r.latitude, lon: r.longitude, population: r.population };
      });
      resolve({ tool: 'weather_geocode', query: a.place, results: places, count: places.length, source: 'open-meteo', ts: new Date().toISOString() });
    });
  });
};

RUN_L49_TABLE.weather_aqi_check = async function(a) {
  return new Promise(function(resolve) {
    omAir(a.latitude, a.longitude, function(err, data) {
      if (err || !data) return resolve({ tool: 'weather_aqi_check', error: String(err || 'no data'), fallback: true });
      var c = data.current || {};
      resolve({ tool: 'weather_aqi_check', lat: a.latitude, lon: a.longitude,
                pm10: c.pm10 || null, ozone: c.ozone || null,
                no2: c.nitrogen_dioxide || null, so2: c.sulphur_dioxide || null, co: c.carbon_monoxide || null,
                note: 'pm25 not available on free Open-Meteo AQ feed',
                source: 'open-meteo-aq', ts: new Date().toISOString() });
    });
  });
};

RUN_L49_TABLE.weather_risk_flags = async function(a) {
  var days = Math.max(1, Math.min(14, a.days || 3));
  return new Promise(function(resolve) {
    omForecast(a.latitude, a.longitude, days, function(err, data) {
      if (err || !data) return resolve({ tool: 'weather_risk_flags', error: String(err || 'no data'), fallback: true });
      var flags = [];
      var d = data.daily;
      (d.time || []).forEach(function(t, i) {
        var pp = d.precipitation_probability_max ? d.precipitation_probability_max[i] : null;
        var w = d.wind_speed_10m_max ? d.wind_speed_10m_max[i] : null;
        var hi = d.temperature_2m_max[i];
        var lo = d.temperature_2m_min[i];
        if (pp >= 70) flags.push({ date: t, flag: 'heavy_rain', detail: 'precip ' + pp + '%' });
        if (w >= 40) flags.push({ date: t, flag: 'high_wind', detail: 'max ' + w + ' km/h' });
        if (hi >= 35) flags.push({ date: t, flag: 'heat', detail: 'high ' + hi + 'C' });
        if (lo <= -10) flags.push({ date: t, flag: 'cold', detail: 'low ' + lo + 'C' });
        if ((d.weathercode && d.weathercode[i] >= 95)) flags.push({ date: t, flag: 'thunderstorm', detail: 'code ' + d.weathercode[i] });
      });
      resolve({ tool: 'weather_risk_flags', lat: a.latitude, lon: a.longitude, horizon_days: days, flags: flags, count: flags.length, source: 'open-meteo', ts: new Date().toISOString() });
    });
  });
};

RUN_L49_TABLE.city_climate_brief = async function(a) {
  var days = Math.max(1, Math.min(14, a.days || 7));
  return new Promise(function(resolve) {
    omGeo(a.place, 1, function(err1, geo) {
      var res = (geo && geo.results) || [];
      if (err1 || !res.length) return resolve({ tool: 'city_climate_brief', error: String(err1 || 'place not found'), fallback: true });
      var lat = res[0].latitude;
      var lon = res[0].longitude;
      var brief = { place: res[0].name + (res[0].country ? ', ' + res[0].country : ''), lat: lat, lon: lon };
      omForecast(lat, lon, days, function(err2, fc) {
        omAir(lat, lon, function(err3, aq) {
          if (!err2 && fc) {
            var d = fc.daily;
            brief.current = { temp_c: fc.current.temperature_2m, humidity_pct: fc.current.relative_humidity_2m, wind_kmh: fc.current.wind_speed_10m };
            brief.forecast = (d.time || []).map(function(t, i) {
              return { date: t, high_c: d.temperature_2m_max[i], low_c: d.temperature_2m_min[i], condition: WMO[d.weathercode[i]] || d.weathercode[i] };
            });
          }
          if (!err3 && aq) {
            var c = aq.current || {};
            brief.air = { pm10: c.pm10 || null, ozone: c.ozone || null, no2: c.nitrogen_dioxide || null };
          }
          resolve(Object.assign({ tool: 'city_climate_brief', source: 'open-meteo', ts: new Date().toISOString() }, brief));
        });
      });
    });
  });
};

RUN_L49_TABLE.fx_rate_lookup = async function(a) {
  var base = (a.base || 'USD').toUpperCase();
  var want = (a.currencies || ['EUR', 'CNY', 'JPY', 'GBP']).map(function(c) { return c.toUpperCase(); });
  return new Promise(function(resolve) {
    fxRates(function(err, data) {
      if (err || !data) return resolve({ tool: 'fx_rate_lookup', error: String(err || 'no data'), fallback: true });
      var out = { code: base, updated_utc: data.time_last_update_utc };
      want.forEach(function(c) {
        if (c === base) out['rates'] = out['rates'] || {};
        if (c === base) { out.rates[c] = 1; } else { out.rates[c] = data.rates[c] || null; }
      });
      resolve({ tool: 'fx_rate_lookup', base: base, rates: out.rates, source: 'er-api.com', ts: new Date().toISOString() });
    });
  });
};

RUN_L49_TABLE.fx_pair_convert = async function(a) {
  var from = (a.from || 'USD').toUpperCase();
  var to = (a.to || 'CNY').toUpperCase();
  var amount = a.amount || 0;
  return new Promise(function(resolve) {
    fxRates(function(err, data) {
      if (err || !data) return resolve({ tool: 'fx_pair_convert', error: String(err || 'no data'), fallback: true });
      var r = data.rates;
      var rFrom = r[from] || null;
      var rTo = r[to] || null;
      if (!rFrom || !rTo) return resolve({ tool: 'fx_pair_convert', error: 'unsupported currency pair ' + from + '/' + to, fallback: true });
      var converted = amount / rFrom * rTo;
      resolve({ tool: 'fx_pair_convert', amount: amount, from: from, to: to, rate: Math.round(converted / amount * 10000) / 10000,
                converted: Math.round(converted * 10000) / 10000, source: 'er-api.com', updated_utc: data.time_last_update_utc, ts: new Date().toISOString() });
    });
  });
};

// -- Export ------------------------------------------------------------------
function runL49(name, args) {
  var fn = RUN_L49_TABLE[name];
  if (!fn) throw new Error('unknown level49 tool: ' + name);
  return fn(args || {});
}

module.exports = {
  L49_TOOLS: L49_TOOLS,
  runL49: runL49,
  PRICE_BY_TOOL: (function() {
    var m = {};
    L49_TOOLS.forEach(function(t) { m[t.name] = { usd: t._price || 0.05, atomic: Math.round((t._price || 0.05) * 1e6) }; });
    return m;
  })()
};

console.log('[level49-weather] loaded', L49_TOOLS.length, 'tools');
