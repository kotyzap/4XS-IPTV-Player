// Public default list: big-name free news & weather channels that the broadcasters publish themselves
// (official or free ad-supported streams over https with CORS, so they play straight in a browser on iptv.4xs.dev).
// Checked 2026-12-20; source: iptv-org. Copy to channels.js to make your own list (channels.js is git-ignored and replaces this file).
// Fields: n = name, u = HLS (.m3u8) URL, g = categories; a flag group (e.g. "🇺🇸 USA") becomes a country chip.
var BASE_CHANNELS = [
  { n:"CNN International", u:"https://d3bp6dwmpbdajl.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-ury0meh5m4nzm/index.m3u8", g:"News;🇺🇳 International" },
  { n:"Bloomberg TV", u:"https://www.bloomberg.com/media-manifest/streams/eu.m3u8", g:"Business;🇺🇳 International" },
  { n:"Al Jazeera English", u:"https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8", g:"News;🇺🇳 International" },
  { n:"DW English", u:"https://amg01644-amg01644c1-amgplt0343.playout.now3.amagi.tv/ts-eu-w1-n2/playlist/amg01644-amg01644c1-amgplt0343/playlist.m3u8", g:"News;🇺🇳 International" },
  { n:"France 24 English", u:"https://live.france24.com/hls/live/2037218-b/F24_EN_HI_HLS/master_5000.m3u8", g:"News;🇺🇳 International" },
  { n:"NHK World-Japan", u:"https://media-tyo.hls.nhkworld.jp/hls/w/live/master.m3u8", g:"News;🇯🇵 Japan" },
  { n:"Reuters TV", u:"https://amg00453-reuters-amg00453c1-rakuten-uk-2110.playouts.now.amagi.tv/playlist/amg00453-reuters-reuters-rakutenuk/playlist.m3u8", g:"News;🇺🇳 International" },
  { n:"i24NEWS English", u:"https://hlspackager.akamaized.net/live/DB/i24_ENGLISH/HLS/i24_ENGLISH.m3u8", g:"News;🇺🇳 International" },
  { n:"ABC News Live", u:"https://abcnews-livestreams.akamaized.net/out/v1/42a9b78d0a1f4b6599bbdfb1ae512bc4/abcn-live-01-cmaf-manifest/abcn-live-01-index.m3u8", g:"News;🇺🇸 USA" },
  { n:"NBC News NOW", u:"https://d1si3n1st4nkgb.cloudfront.net/10502/88896001/hls/master.m3u8?ads.xumo_channelId=88896001", g:"News;🇺🇸 USA" },
  { n:"LiveNOW from FOX", u:"https://aka-live1050.delivery.roku.com/eaf7d889-16e0-4c14-a299-a2932df9f467/t2-origin/out/v1/live.m3u8", g:"News;🇺🇸 USA" },
  { n:"Scripps News", u:"https://aka-live1050.delivery.roku.com/a48b72c9-5755-4ede-9dac-9e51e4ca5cc8/t2-origin/out/v1/live.m3u8", g:"News;🇺🇸 USA" },
  { n:"USA TODAY", u:"https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg00731-gannettcoinc-usatodaynews-plex/playlist.m3u8", g:"News;🇺🇸 USA" },
  { n:"TODAY All Day", u:"https://d37kx062o4ii0p.cloudfront.net/master.m3u8", g:"News;🇺🇸 USA" },
  { n:"Cheddar News", u:"https://hls.livecdn.io/cheddar.com/cheddar/playlist.m3u8", g:"Business;🇺🇸 USA" },
  { n:"CNBC UK", u:"https://amg01079-nbcuuk-amg01079c2-samsung-gb-1258.playouts.now.amagi.tv/playlist.m3u8", g:"Business;🇬🇧 UK" },
  { n:"TalkTV", u:"https://488f4ce4.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/TEctZ2JfVGFsa19ITFM/playlist.m3u8", g:"News;🇬🇧 UK" },
  { n:"Sky News Australia", u:"https://skynewsau-live-premium.akamaized.net/hls/live/2105299/skynews/live.m3u8", g:"News;🇦🇺 Australia" },
  { n:"ABC News Australia", u:"https://abc-news-dmd-streams-1.akamaized.net/out/v1/701126012d044971b3fa89406a440133/index.m3u8", g:"News;🇦🇺 Australia" },
  { n:"Arirang", u:"https://amdlive-ch02-ctnd-com.akamaized.net/arirang_2ch/smil:arirang_2ch.smil/playlist.m3u8", g:"News;🇰🇷 Korea" },
  { n:"The Weather Channel", u:"https://twcprod-live.twc-tv.com/v1/manifest/b4d4d63a49309cc5140171fb2e92485c31be1e9e/DSP_6228e4760505741a116f1ba2_twcprod-live/6bf09ce5-366b-463c-b67e-c4b799f73c3f/4.m3u8", g:"Weather;🇺🇸 USA" },
  { n:"Fox Weather", u:"https://aka-live1050.delivery.roku.com/2ff50939-341e-4fa8-becf-718769322f14/t2-origin/out/v1/live.m3u8", g:"Weather;🇺🇸 USA" },
  { n:"AccuWeather NOW", u:"https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg00684-accuweather-accuweather-plex/playlist.m3u8", g:"Weather;🇺🇸 USA" },
  { n:"Weathernews", u:"https://rch01e-alive-hls.akamaized.net/38fb45b25cdb05a1/out/v1/4e907bfabc684a1dae10df8431a84d21/index.m3u8", g:"Weather;🇯🇵 Japan" },
  { n:"DVTV Extra", u:"https://antik.streaming.tivio.studio/channels/IxLi19VRasgu94bIaXbH/index.m3u8", g:"News;🇨🇿 Czechia" },
];
