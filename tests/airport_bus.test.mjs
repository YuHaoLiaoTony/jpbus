import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAirportTimeSec, formatHoktoLineNameZh } from '../server/hokto.mjs';
import {
  parseChuoAirportTimetableHtml,
  parseChuoStopMapCoords,
} from '../server/chuo_airport.mjs';

test('parseAirportTimeSec parses HH:MM and wraps past midnight', () => {
  assert.equal(parseAirportTimeSec('05:20', 0), 5 * 3600 + 20 * 60);
  assert.equal(parseAirportTimeSec('00:15', 23 * 3600 + 50 * 60), 24 * 3600 + 15 * 60);
  assert.equal(parseAirportTimeSec('invalid', 0), null);
});

test('formatHoktoLineNameZh produces traveler-friendly Traditional Chinese names', () => {
  assert.equal(formatHoktoLineNameZh('l_toshin', '札幌都心線', '札幌都心線'), '新千歲機場連絡巴士・札幌都心線');
  assert.equal(formatHoktoLineNameZh('okadama', '丘珠機場線', '丘珠空港線'), '丘珠機場線');
});

test('parseChuoAirportTimetableHtml parses columns, operator flags, stop mapKeys, and times', () => {
  const sampleHtml = `
    <table id='TimeTable'>
      <tr>
        <th class='Kbn'>区分</th><th class='Unko'>運行会社</th>
        <th class='Rosn'>中央<br>新千歳</th>
        <th class='Rosn'>北都<br>新千歳</th>
      </tr>
      <tr>
        <th class='Kbn'>乗</th>
        <th class='BusStop'>宮の沢駅 [<a href='index.cgi?ope=map&n=3392,29'>MAP</a>]<br>Miyanosawa Sta.</th>
        <td>07:35</td><td>08:05</td>
      </tr>
      <tr>
        <th class='Kbn'>降</th>
        <th class='BusStop'>新千歳空港ＡＮＡ前 [<a href='index.cgi?ope=map&n=2497,11'>MAP</a>]<br>CTS ANA</th>
        <td>08:35</td><td>09:05</td>
      </tr>
    </table>
  `;
  const parsed = parseChuoAirportTimetableHtml(sampleHtml);
  assert.equal(parsed.columns.length, 2);
  assert.equal(parsed.columns[0].isChuo, true);
  assert.equal(parsed.columns[0].isHokto, false);
  assert.equal(parsed.columns[1].isHokto, true);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].mapKey, '3392,29');
  assert.equal(parsed.rows[0].nameJa, '宮の沢駅');
  assert.deepEqual(parsed.rows[0].times, ['07:35', '08:05']);
});

test('parseChuoStopMapCoords extracts Leaflet marker coordinates', () => {
  const html = `var marker = L.marker([43.08944, 141.27570], { icon: stopIcon }).addTo(map);`;
  assert.deepEqual(parseChuoStopMapCoords(html), { lat: 43.08944, lon: 141.2757 });
});
