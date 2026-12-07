export const KANTO_AREAS = [
  {
    id: 'all',
    nameZh: '全東京・關東',
    nameJa: '東京・関東全域',
    nameEn: 'All Tokyo & Kanto',
    center: [35.6812, 139.7671],
    zoom: 11,
  },
  {
    id: 'tokyo_west',
    nameZh: '新宿・澀谷・六本木',
    nameJa: '新宿・渋谷・六本木',
    nameEn: 'Shinjuku & Shibuya',
    center: [35.6762, 139.706],
    zoom: 13,
  },
  {
    id: 'tokyo_east',
    nameZh: '東京站・上野・淺草・台場',
    nameJa: '東京・上野・浅草・お台場',
    nameEn: 'Tokyo, Asakusa & Odaiba',
    center: [35.695, 139.785],
    zoom: 13,
  },
  {
    id: 'chiba',
    nameZh: '千葉・舞濱・市川',
    nameJa: '千葉・舞浜・市川',
    nameEn: 'Chiba & Maihama',
    center: [35.685, 139.925],
    zoom: 12,
  },
];

const ODPT_TOKEN = (process.env.ODPT_ACCESS_TOKEN || '').trim();

export const KANTO_STATIC_FEEDS = [
  {
    id: 'toei_bus',
    regionId: 'kanto',
    areaId: 'tokyo_east',
    nameJa: '都営バス（東京都交通局）',
    nameZh: '東京都營巴士（23區 130+ 路線 GPS）',
    nameEn: 'Toei Bus (Tokyo)',
    color: '#16A34A',
    gtfsUrl: 'https://api-public.odpt.org/api/v4/files/Toei/data/ToeiBus-GTFS.zip',
    sourceName: 'ODPT 公開資料 東京都交通局 都営バス GTFS-JP / GTFS-RT',
    hasGtfsRt: true,
  },
  {
    id: 'toei_train',
    regionId: 'kanto',
    areaId: 'tokyo_west',
    nameJa: '都営地下鉄・東京さくらトラム・日暮里舎人ライナー',
    nameZh: '都營地下鐵（淺草・三田・新宿・大江戶線）／都電荒川線',
    nameEn: 'Toei Subway & Toden Arakawa Line',
    color: '#E11D48',
    gtfsUrl: 'https://api-public.odpt.org/api/v4/files/Toei/data/Toei-Train-GTFS.zip',
    sourceName: 'ODPT 公開資料 東京都交通局 都営交通（鉄道）GTFS-JP',
    hasGtfsRt: false,
  },
  {
    id: 'keisei_chiba',
    regionId: 'kanto',
    areaId: 'chiba',
    nameJa: '京成バス千葉ウエスト（旧京成トランジットバス）',
    nameZh: '京成巴士千葉（市川・浦安・舞濱周邊）',
    nameEn: 'Keisei Bus Chiba West',
    color: '#2563EB',
    gtfsUrl:
      'https://api.gtfs-data.jp/v2/organizations/keisei-transitbus/feeds/keiseitransitbus/files/feed.zip?rid=current',
    sourceName: 'GTFSデータリポジトリ 京成トランジットバス GTFS-JP',
    hasGtfsRt: false,
  },
  ...(ODPT_TOKEN
    ? [
        {
          id: 'yokohama_bus',
          regionId: 'kanto',
          areaId: 'tokyo_west',
          nameJa: '横浜市営バス',
          nameZh: '橫濱市營巴士（ODPT 授權）',
          nameEn: 'Yokohama Municipal Bus',
          color: '#0284C7',
          gtfsUrl: `https://api.odpt.org/api/v4/files/YokohamaMunicipal/data/YokohamaMunicipal-Bus-GTFS.zip?acl:consumerKey=${encodeURIComponent(ODPT_TOKEN)}`,
          sourceName: 'ODPT 横浜市交通局 GTFS-JP',
          hasGtfsRt: false,
        },
      ]
    : []),
];

export const KANTO_REALTIME_FEEDS = [
  {
    id: 'toei_bus',
    regionId: 'kanto',
    areaId: 'tokyo_east',
    nameJa: '都営バス',
    nameZh: '東京都營巴士（GPS 即時定位）',
    nameEn: 'Toei Bus',
    color: '#16A34A',
    sourceName: 'ODPT 公開資料 都営バス GTFS-RT (Protobuf)',
    vehiclePositionsUrl: 'https://api-public.odpt.org/api/v4/gtfs/realtime/ToeiBus',
    tripUpdatesUrl: '',
    center: [35.6812, 139.7671],
  },
];
