import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHakobusCatalogHtml,
  parseHakobusRouteHtml,
  parseHakobusTimetableHtml,
} from '../server/hakobus.mjs';

describe('Hakodate Bus HTML parsers', () => {
  it('parses catalog table rows including full-width 47A and reverse direction continuation rows', () => {
    const sampleCatalog = `
      <table class="route_table">
        <tr><th>路線選択</th><th>系統</th><th>行先</th><th>経由地</th></tr>
        <tr class="itemDiv" onclick="routeClick('2049')">
          <td>４７Ａ系統</td>
          <td>４７A系統</td>
          <td>昭和営業所前</td>
          <td>五稜郭・テーオーデパート・亀田小</td>
        </tr>
        <tr class="itemDiv">
          <td>４７Ａ系統</td>
          <td>函館駅前</td>
          <td>桐花通中央・テーオーデパート・五稜郭</td>
        </tr>
        <tr class="itemDiv" onclick="routeClick('1008')">
          <td>２５系統</td>
          <td>２５系統</td>
          <td>函館駅前・函館バスセンター</td>
          <td>総合分庁舎前・西桔梗・五稜郭</td>
        </tr>
      </table>
    `;

    const map = parseHakobusCatalogHtml(sampleCatalog);
    assert.equal(map.size, 2);

    const r47a = map.get('2049');
    assert.ok(r47a);
    assert.equal(r47a.shortName, '47A');
    assert.deepEqual(r47a.destinations, ['昭和営業所前', '函館駅前']);
    assert.equal(r47a.vias.length, 2);

    const r25 = map.get('1008');
    assert.equal(r25.shortName, '25');
  });

  it('parses ordered stops, timetable codes, and live up/down bus positions with delays', () => {
    const sampleRouteHtml = `
      <div>
        <a href="https://map.hakobus.co.jp/timetable/?busStopCode=10001">時刻表</a>
        <a id="stop_函館駅前_1">函館駅前</a>
      </div>
      <div class="heading-middle-box-min" style="right: 0">
        <span>&nbsp;昭和営業所前&nbsp;行き 約3分遅れ</span>
        <img src="/wgsys/imgp/bus_icon.png" />
      </div></div>
      <div>
        <a href="https://map.hakobus.co.jp/timetable/?busStopCode=10002">時刻表</a>
        <a id="stop_五稜郭_2">五稜郭</a>
      </div>
      <div class="heading-middle-box-min" style="left: 0">
        <img src="/wgsys/imgp/bus_icon.png" />
        <span>函館駅前&nbsp;行き</span>
      </div></div>
      <div>
        <a href="https://map.hakobus.co.jp/timetable/?busStopCode=18413">時刻表</a>
        <a id="stop_昭和営業所前_3">昭和営業所前</a>
      </div>
    `;

    const parsed = parseHakobusRouteHtml(sampleRouteHtml);
    assert.equal(parsed.rawStops.length, 3);
    assert.equal(parsed.rawStops[0].nameJa, '函館駅前');
    assert.equal(parsed.rawStops[0].busStopCode, '10001');
    assert.equal(
      parsed.rawStops[2].timetableUrl,
      'https://map.hakobus.co.jp/timetable/?busStopCode=18413'
    );

    // Downward bus (right: 0) between stop 0 (函館駅前) and stop 1 (五稜郭) with 3-min delay
    assert.equal(parsed.downBuses.length, 1);
    assert.equal(parsed.downBuses[0].headsignJa, '昭和営業所前');
    assert.equal(parsed.downBuses[0].nextStopIdx, 1);
    assert.equal(parsed.downBuses[0].statusZh, '延誤約 3 分');

    // Upward bus (left: 0) between stop 1 (五稜郭) and stop 2 (昭和営業所前), heading toward stop 1
    assert.equal(parsed.upBuses.length, 1);
    assert.equal(parsed.upBuses[0].headsignJa, '函館駅前');
    assert.equal(parsed.upBuses[0].nextStopIdx, 1);
    assert.equal(parsed.upBuses[0].statusZh, '官方即時定位中');
  });

  it('parses official Hakodate Bus stop timetable HTML with colSpan and multi-minute rows', () => {
    const sampleTimetableHtml = `
      <TABLE border=1><TBODY>
      <!-- *** 番号 ***-->
        <TR>
          <TD>番号</TD>
          <TD>41</TD>
          <TD>47A 67</TD>
        </TR>
      <!-- *** 経由 ***-->
        <TR>
          <TD>経由</TD>
          <TD colSpan=2>白鳥町<BR>五稜郭</TD>
        </TR>
      <!-- *** 行き先 ***-->
        <TR>
          <TD>行先</TD>
          <TD>ポリテクセンター函館</TD>
          <TD>函館駅前</TD>
        </TR>
      <!-- *** 時間 ***-->
        <TR>
          <TD bgcolor="#cccccc"><B>7</B></TD>
          <TD><TABLE><TBODY><TR><TD>10</TD><TD>45▲</TD></TR></TBODY></TABLE></TD>
          <TD><TABLE><TBODY><TR><TD>22</TD></TR></TBODY></TABLE></TD>
        </TR>
        <TR>
          <TD bgcolor="#cccccc"><B>8</B></TD>
          <TD><TABLE><TBODY><TR><TD><BR></TD></TR></TBODY></TABLE></TD>
          <TD><TABLE><TBODY><TR><TD>05</TD><TD>35</TD></TR></TBODY></TABLE></TD>
        </TR>
      </TBODY></TABLE>
    `;

    const parsed = parseHakobusTimetableHtml(sampleTimetableHtml);
    assert.equal(parsed.columns.length, 2);
    assert.equal(parsed.columns[1].routeLabel, '47A 67');
    assert.deepEqual(parsed.columns[1].tokens, ['47A', '67']);
    assert.equal(parsed.columns[1].via, '白鳥町 / 五稜郭');
    assert.equal(parsed.columns[1].destination, '函館駅前');

    assert.equal(parsed.departures.length, 5);
    assert.deepEqual(
      parsed.departures.map((d) => `${d.timeStr}:${d.routeLabel}`),
      ['07:10:41', '07:22:47A 67', '07:45:41', '08:05:47A 67', '08:35:47A 67']
    );
  });
});
