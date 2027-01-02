// Kindle dashboard weather JSON: GET /api/kindle-weather
// Location auto from Cloudflare IP geolocation (request.cf, city-level).
// Kindle has no GPS; coords rounded to 0.1 deg (~11 km), never stored/logged.
// Override: ?lat=&lon=&place=  Fallback: Hanoi.
const CITY_VN = {'Hanoi':'Hà Nội','Ha Noi':'Hà Nội','Ho Chi Minh City':'TP. Hồ Chí Minh','Saigon':'TP. Hồ Chí Minh','Da Nang':'Đà Nẵng','Hai Phong':'Hải Phòng','Can Tho':'Cần Thơ','Hue':'Huế','Nha Trang':'Nha Trang','Da Lat':'Đà Lạt','Lao Cai':'Lào Cai','Ha Long':'Hạ Long','Vung Tau':'Vũng Tàu','Quy Nhon':'Quy Nhơn','Buon Ma Thuot':'Buôn Ma Thuột','Vinh':'Vinh','Thanh Hoa':'Thanh Hóa','Nam Dinh':'Nam Định','Thai Nguyen':'Thái Nguyên','Bac Ninh':'Bắc Ninh','Hai Duong':'Hải Dương','Hung Yen':'Hưng Yên','Ninh Binh':'Ninh Bình','Ha Tinh':'Hà Tĩnh','Quang Binh':'Quảng Bình','Quang Tri':'Quảng Trị','Quang Nam':'Quảng Nam','Quang Ngai':'Quảng Ngãi','Binh Dinh':'Bình Định','Phu Yen':'Phú Yên','Khanh Hoa':'Khánh Hòa','Ninh Thuan':'Ninh Thuận','Binh Thuan':'Bình Thuận','Kon Tum':'Kon Tum','Gia Lai':'Gia Lai','Dak Lak':'Đắk Lắk','Lam Dong':'Lâm Đồng','Dong Nai':'Đồng Nai','Binh Duong':'Bình Dương','Long An':'Long An','Tien Giang':'Tiền Giang','Ben Tre':'Bến Tre','Tra Vinh':'Trà Vinh','Vinh Long':'Vĩnh Long','Dong Thap':'Đồng Tháp','An Giang':'An Giang','Kien Giang':'Kiên Giang','Hau Giang':'Hậu Giang','Soc Trang':'Sóc Trăng','Bac Lieu':'Bạc Liêu','Ca Mau':'Cà Mau','Tay Ninh':'Tây Ninh','Binh Phuoc':'Bình Phước','Ha Giang':'Hà Giang','Cao Bang':'Cao Bằng','Bac Kan':'Bắc Kạn','Tuyen Quang':'Tuyên Quang','Lang Son':'Lạng Sơn','Yen Bai':'Yên Bái','Son La':'Sơn La','Dien Bien':'Điện Biên','Lai Chau':'Lai Châu','Hoa Binh':'Hòa Bình','Phu Tho':'Phú Thọ','Quang Ninh':'Quảng Ninh','Nghe An':'Nghệ An','Ba Ria - Vung Tau':'Bà Rịa - Vũng Tàu'};

export async function onRequestGet(context) {
  const req = context && context.request;
  const url = new URL((req && req.url) || 'https://x/api/kindle-weather');
  const q = url.searchParams;
  const cf = (req && req.cf) || {};
  let lat = 21.0285, lon = 105.8542, place = 'Hà Nội', source = 'fallback';
  const qLat = parseFloat(q.get('lat')), qLon = parseFloat(q.get('lon'));
  if (isFinite(qLat) && isFinite(qLon) && Math.abs(qLat) <= 90 && Math.abs(qLon) <= 180) {
    lat = qLat; lon = qLon; source = 'config';
    const qp = (q.get('place') || '').replace(/[^A-Za-zÀ-ỹ .'-]/g, '').trim().slice(0, 28);
    if (qp) place = qp;
  } else {
    const cLat = parseFloat(cf.latitude), cLon = parseFloat(cf.longitude);
    if (isFinite(cLat) && isFinite(cLon) && Math.abs(cLat) <= 90 && Math.abs(cLon) <= 180 && !(cLat === 0 && cLon === 0)) {
      lat = cLat; lon = cLon; source = 'ip';
      const city = (cf.city || cf.region || '').trim();
      if (city) place = CITY_VN[city] || city.replace(/[^A-Za-zÀ-ỹ .'-]/g, '').trim().slice(0, 28) || place;
    }
  }
  lat = Math.round(lat * 10) / 10;
  lon = Math.round(lon * 10) / 10;
  const api = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
    '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
    '&forecast_days=7&timezone=Asia%2FBangkok';
  const r = await fetch(api, { cf: { cacheTtl: 900 } });
  if (!r.ok) {
    return new Response(JSON.stringify({ error: 'weather ' + r.status }),
      { status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  const d = await r.json();
  d.place = place;
  d.location_source = source;
  return new Response(JSON.stringify(d),
    { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}
