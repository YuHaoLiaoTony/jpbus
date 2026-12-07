import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseJrStationCsv,
  parseJrTimetableCsv,
  parseEkihatsuJson,
  parseVtimeHtml,
  parseResultCgiFares,
  computeTrainFareSummary,
  HOKKAIDO_TRAIN_LINES,
} from '../server/jr_hokkaido.mjs';
import { getJstContext } from '../server/dynamics.mjs';

describe('JR Hokkaido & Donan Isaribi Railway parsers', () => {
  it('parses station.csv with coordinates, numbering, area classification, facilities, and Asahikawa fallback', () => {
    const csv = [
      '駅ID,駅名(漢字),駅名(かな),駅ナンバリング(記号),駅ナンバリング(数字),駅ナンバリング(色ID),みどりの窓口,Kitaca対応改札機,駅ロッカー,話せる券売機,GoogleMapURL,みどりの窓口(営業時間),バリアフリーリンク',
      '104,函館,はこだて,H,75,02,"<span class=""maru"">○</span>","<span class=""maru"">○</span>","<span class=""maru"">○</span>","<span class=""maru"">○</span>","https://www.google.co.jp/maps/place/函館駅/@41.7732691,140.7264319,17z",6：30〜19：00,https://example.jp/bf',
      '1,札幌,さっぽろ,,01,01,"<span class=""maru"">○</span>","<span class=""maru"">○</span>","<span class=""maru"">○</span>","<span class=""maru"">○</span>","https://www.google.co.jp/maps/place/札幌駅/@43.0696623,141.3507553,17z",5：40〜22：00,',
      '84,旭川,あさひかわ,A,28,06,"<span class=""maru"">○</span>","<span class=""batsu"">×</span>","<span class=""maru"">○</span>","<span class=""batsu"">×</span>","https://www.google.co.jp/search?q=JR旭川駅",7：00〜20：00,',
      '454,帯広,おびひろ,K,31,07,"<span class=""maru"">○</span>","<span class=""batsu"">×</span>","<span class=""maru"">○</span>","<span class=""batsu"">×</span>","https://www.google.co.jp/maps/place/帯広駅/@42.9180371,143.2020112,17z",6：30〜20：00,',
      '999,奥津軽いまべつ,おくつがるいまべつ,,,12,,,,,"https://www.google.co.jp/maps/place/x/@41.145,140.515,17z",,',
    ].join('\n');

    const stations = parseJrStationCsv(csv);
    assert.equal(stations.length, 4, 'Should exclude Aomori-side Okutsugaru-Imabetsu');

    const hakodate = stations.find((s) => s.rawId === '104');
    assert.equal(hakodate.stationId, 'jr:104');
    assert.equal(hakodate.stationCode, 'H75');
    assert.equal(hakodate.areaId, 'do-nan');
    assert.equal(hakodate.nameEn, 'Hakodate');
    assert.equal(hakodate.facilities.hasMidoriWindow, true);
    assert.equal(hakodate.facilities.hasKitaca, true);
    assert.equal(hakodate.facilities.hasLocker, true);
    assert.equal(hakodate.facilities.midoriHours, '6:30〜19:00');

    const sapporo = stations.find((s) => s.rawId === '1');
    assert.equal(sapporo.stationCode, '01');
    assert.equal(sapporo.areaId, 'do-o');

    const asahikawa = stations.find((s) => s.rawId === '84');
    assert.equal(asahikawa.areaId, 'do-hoku');
    assert.equal(asahikawa.facilities.hasKitaca, false);
    assert.ok(Math.abs(asahikawa.lat - 43.7627) < 0.01);

    const obihiro = stations.find((s) => s.rawId === '454');
    assert.equal(obihiro.areaId, 'do-to');
    assert.equal(obihiro.nameZh, '帶廣');
  });

  it('parses timetable.csv and groups directions by station ID', () => {
    const csv = [
      '駅ID,駅名,方面名,駅発時刻表ページ呼出しパラメータ',
      '9643,新函館北斗,北海道新幹線：仙台・東京,node=%E6%96%B0%E5%87%BD%E9%A4%A8%E5%8C%97%E6%96%97&linename=%EF%BC%AA%EF%BC%B2%E5%8C%97%E6%B5%B7%E9%81%93%E6%96%B0%E5%B9%B9%E7%B7%9A&directionname=%E4%BB%99%E5%8F%B0%E3%83%BB%E6%9D%B1%E4%BA%AC&next_node_id=103',
      '9643,新函館北斗,函館本線：函館,node=%E6%96%B0%E5%87%BD%E9%A4%A8%E5%8C%97%E6%96%97&linename=%EF%BC%AA%EF%BC%B2%E5%87%BD%E9%A4%A8%E6%9C%AC%E7%B7%9A&directionname=%E5%87%BD%E9%A4%A8&next_node_id=4154',
    ].join('\n');

    const byStation = parseJrTimetableCsv(csv);
    const dirs = byStation.get('9643');
    assert.equal(dirs.length, 2);
    assert.equal(dirs[0].nextNodeId, '103');
    assert.equal(dirs[1].directionName, '函館');
  });

  it('parses SearchEkihatsuTime JSON with 無印 defaults and color-disambiguated train types', () => {
    const sample = {
      error: { code: '0', message: '' },
      direction_name: '新千歳空港・苫小牧',
      dest: [
        { short_name: '無印', full_name: '新千歳空港' },
        { short_name: '函', full_name: '函館' },
      ],
      type: [
        { short_name: '無印', full_name: '快速', color: '#0055ff' },
        { short_name: '特', full_name: '特別快速', color: '#0055ff' },
        { short_name: '特', full_name: '特急', color: '#ff0000' },
      ],
      timetable: [
        {
          hour: '9',
          minutes: [
            {
              dep_minute: '30',
              color: '#00b2eb',
              dest: { name: '　', color: '#0055ff' },
              type: { name: '特', color: '#0055ff' },
            },
            {
              dep_minute: '45',
              color: '#00b2eb',
              dest: { name: '　', color: '#0055ff' },
              type: { name: '　', color: '#0055ff' },
            },
            {
              dep_minute: '58',
              color: '#00b2eb',
              dest: { name: '函', color: '#ff0000' },
              type: { name: '特', color: '#ff0000' },
            },
          ],
        },
      ],
    };

    const jst = getJstContext('2026-11-30', '09:20');
    const parsed = parseEkihatsuJson(sample, jst);
    assert.equal(parsed.totalDeparturesToday, 3);
    assert.equal(parsed.upcoming.length, 3);

    // 09:30 -> 特別快速 往 新千歲空港 (disambiguated by blue #0055ff)
    assert.equal(parsed.upcoming[0].typeZh, '特別快速');
    assert.equal(parsed.upcoming[0].destZh, '新千歲空港');
    assert.equal(parsed.upcoming[0].etaMinutes, 10);

    // 09:45 -> 快速 往 新千歲空港 (blank -> 無印)
    assert.equal(parsed.upcoming[1].typeZh, '快速');
    assert.equal(parsed.upcoming[1].destZh, '新千歲空港');

    // 09:58 -> 特急 往 函館 (disambiguated by red #ff0000)
    assert.equal(parsed.upcoming[2].typeZh, '特急');
    assert.equal(parsed.upcoming[2].destZh, '函館');
  });

  it('parses vtime.php vertical HTML for Hokuto Express trains with stop arrival/departure merging', () => {
    const html = `
      <div id="senkuName">［特急］すずらん・北斗(函館―札幌) 下り</div>
      <div id="timeHeader"><table>
        <tr class="row B01"><td class="train"><span>1D</span></td><td class="train"><span>3D</span></td></tr>
        <tr class="row B03"><td class="train" style="color: #FF0000;"><span>北斗</span></td><td class="train" style="color: #FF0000;"><span>北斗</span></td></tr>
        <tr class="row B05"><td class="train"><span>1</span></td><td class="train"><span>3</span></td></tr>
      </table></div>
      <div id="ekidoriBody"><table>
        <tr class="row B13"><td><span>始発</span></td><td></td></tr>
        <tr class="row C01"><td><span>編成</span></td><td></td></tr>
        <tr class="row A01"><td><span data-eid="411">函館</span></td><td>発</td></tr>
        <tr class="row A01"><td><span data-eid="416">新函館北斗</span></td><td>発</td></tr>
        <tr class="row A01"><td><span>東室蘭</span></td><td>着</td></tr>
        <tr class="row A01"><td><span>東室蘭</span></td><td>発</td></tr>
        <tr class="row A01"><td><span>札幌</span></td><td>着</td></tr>
        <tr class="row B17"><td><span>番線</span></td><td></td></tr>
        <tr class="row B14"><td><span>終着</span></td><td></td></tr>
      </table></div>
      <div id="timeBody"><table>
        <tr class="row B13"><td class="train"><span>函館<br />602</span></td><td class="train"><span>函館<br />737</span></td></tr>
        <tr class="row C01"><td class="train"><img src="../jsecgi/img_icon/greensiteidai0.png" /><img src="../jsecgi/img_icon/zensekisitei0.png" /></td><td class="train"><img src="../jsecgi/img_icon/zensekisitei0.png" /></td></tr>
        <tr class="row A01"><td class="train"><span>602</span></td><td class="train"><span>737</span></td></tr>
        <tr class="row A01"><td class="train"><span>620</span></td><td class="train"><span>755</span></td></tr>
        <tr class="row A01"><td class="train"><span>820</span></td><td class="train"><span>955</span></td></tr>
        <tr class="row A01"><td class="train"><span>823</span></td><td class="train"><span>958</span></td></tr>
        <tr class="row A01"><td class="train"><span>950</span></td><td class="train"><span>1125</span></td></tr>
        <tr class="row B17"><td class="train"><span>(7)</span></td><td class="train"><span>(8)</span></td></tr>
        <tr class="row B14"><td class="train"><span>札幌<br />950</span></td><td class="train"><span>札幌<br />1125</span></td></tr>
      </table></div>
    `;

    const parsed = parseVtimeHtml(html);
    assert.equal(parsed.stations.length, 4);
    assert.equal(parsed.trains.length, 2);

    const t1 = parsed.trains[0];
    assert.equal(t1.trainNameJa, '北斗 1号');
    assert.equal(t1.category, 'express');
    assert.equal(t1.firstDepTime, '06:02');
    assert.equal(t1.lastArrTime, '09:50');
    assert.equal(t1.stops.length, 4);
    assert.equal(t1.stops[2].nameJa, '東室蘭');
    assert.equal(t1.stops[2].arrTime, '08:20');
    assert.equal(t1.stops[2].depTime, '08:23');
    assert.deepEqual(
      t1.seatBadges.map((b) => b.code),
      ['green', 'all_reserved']
    );
    assert.equal(t1.platformNo, '7');
    assert.equal(t1.platformStationJa, '札幌');
  });

  it('parses result.cgi official fare HTML and computes local/rapid/express fare breakdowns', () => {
    const html = `
      <span id="dist_total1">28.0</span>km
      <span id="fare_total1">1,840</span>
      <span id="fare_unqin1">680</span>
      <span id="fare_ryokin1">1,160</span>
      <div class="route-label">特急北斗6号</div>
      <select name="rate_range[1]"><option value="1930" title="green">グリーン</option><option value="1160" title="reserved">指定席</option></select>
      <span id="dist_total2">28.0</span>km
      <span id="fare_total2">680</span>
      <span id="fare_unqin2">680</span>
      <span id="fare_ryokin2">0</span>
      <div class="route-label">ＪＲ函館本線</div>
    `;
    const fare = parseResultCgiFares(html);
    assert.equal(fare.distanceKm, 28.0);
    assert.equal(fare.baseFare, 680);
    assert.equal(fare.expressFee, 1160);
    assert.equal(fare.greenFee, 1930);

    const localFare = computeTrainFareSummary(fare, 'local', []);
    assert.equal(localFare.totalFare, 680);
    assert.equal(localFare.labelZh, '¥680');

    const expFare = computeTrainFareSummary(fare, 'express', [{ code: 'all_reserved' }]);
    assert.equal(expFare.totalFare, 1840);
    assert.equal(expFare.surcharge, 1160);
    assert.ok(expFare.labelZh.includes('1,840'));
  });

  it('covers all 25 Hokkaido rail/subway/streetcar lines including Hakodate, Sapporo, Shinkansen, and Donan Isaribi', () => {
    assert.equal(HOKKAIDO_TRAIN_LINES.length, 25);
    const ids = new Set(HOKKAIDO_TRAIN_LINES.map((l) => l.id));
    for (const required of [
      'jr_hakodate_south',
      'jr_express_hokuto',
      'jr_shinkansen',
      'donan_isaribi',
      'sapporo_namboku',
      'sapporo_tozai',
      'sapporo_toho',
      'sapporo_streetcar',
      'jr_rapid_airport',
      'jr_hakodate_otaru_iwamizawa',
    ]) {
      assert.ok(ids.has(required), `Missing required Hokkaido line ${required}`);
    }
  });
});
