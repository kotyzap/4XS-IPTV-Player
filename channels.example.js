// Example channel list: free-to-air streams published by the broadcasters themselves.
// Copy to channels.js and edit to make your own list (channels.js is git-ignored and overrides this file).
// Fields: n = name, u = HLS (.m3u8) URL, g = category, t = optional tag (e.g. "HEVC").
var BASE_CHANNELS = [
  { n:"Óčko", u:"https://ocko-live.ssl.cdn.cra.cz/channels/ocko/playlist.m3u8", g:"Music" },
  { n:"Óčko Expres", u:"https://ocko-live.ssl.cdn.cra.cz/channels/ocko_expres/playlist.m3u8", g:"Music" },
  { n:"Óčko Gold", u:"https://ocko-live.ssl.cdn.cra.cz/channels/ocko_gold/playlist.m3u8", g:"Music" },
  { n:"Retro Music TV", u:"https://stream.mediawork.cz/retrotv/retrotvHQ1/playlist.m3u8", g:"Music" },
  { n:"JČ1", u:"https://stream.jc1.cz/hls/jc1.m3u8", g:"Local" },
  { n:"Jihočeská TV", u:"https://vysilani.zaktv.cz/broadcast/hls/jtv/index.m3u8", g:"Local" },
  { n:"Plzeň TV", u:"https://vysilani.zaktv.cz/broadcast/hls/ptv/index.m3u8", g:"Local" },
  { n:"ÚTV", u:"https://vysilani.zaktv.cz/broadcast/hls/utv/index.m3u8", g:"Local" },
  { n:"Polar TV", u:"https://stream.polar.cz/polar/polarlive-1/playlist.m3u8", g:"Local" },
  { n:"TV Brno 1", u:"https://stream.polar.cz/tvbrno1/tvbrno1live-1/playlist.m3u8", g:"Local" },
  { n:"Východočeská TV", u:"https://stream.polar.cz/vctv/vctvlive-1/playlist.m3u8", g:"Local" },
  { n:"Elektrika TV", u:"https://rtmp.elektrika.cz/live/myStream.sdp/playlist.m3u8", g:"Other" },
  { n:"TV Noe", u:"https://n105.quickmedia.tv/noetv/live/noetv/Ifd4_1_4/chunks_dvr_timeshift-0-7200.m3u8", g:"Other" },
  { n:"Mňau TV", u:"https://5ca49f2417d90.streamlock.net/mnau/livestream/playlist.m3u8", g:"Kids" },
];
