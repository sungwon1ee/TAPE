// Finding clips from Japan, Korea, Taiwan, Hong Kong and China.
const COUNTRIES = { JP: "japan", KR: "korea", TW: "chinese", HK: "chinese", CN: "chinese", MO: "chinese" };

// Writing system first, because many old channels never set a country.
// Kanji alone is ambiguous, so the channel's country decides when there is one.
export function regionOf(text, country) {
  if (/[\u3040-\u30ff\uff66-\uff9f]/.test(text)) return "japan";
  if (/[\uac00-\ud7a3\u3131-\u318e]/.test(text)) return "korea";
  if (COUNTRIES[country]) return COUNTRIES[country];
  return /[\u4e00-\u9fff]/.test(text) ? "chinese" : null;
}

// Everyday words people wrote on home videos.
const WORDS = {
  JP: ["散歩", "花火", "祭り", "電車", "旅行", "海", "うちの犬", "うちの猫", "雪", "桜", "飲み会", "夜景", "ドライブ", "商店街", "温泉"],
  KR: ["산책", "불꽃놀이", "여행", "바다", "강아지", "고양이", "첫눈", "벚꽃", "지하철", "시장", "야경", "드라이브", "캠핑", "엠티", "동네"],
  TW: ["散步", "煙火", "夜市", "旅行", "海邊", "我家的狗", "我家的貓", "下雪", "捷運", "廟會", "夜景", "火車", "老街", "露營", "跨年"],
};
const LANGUAGE = { JP: "ja", KR: "ko", TW: "zh-Hant" };

const WINDOWS = [];
for (let y = 2007; y <= 2012; y++)
  WINDOWS.push([`${y}-01-01`, `${y}-07-01`], [`${y}-07-01`, `${y + 1}-01-01`]);

const any = (list) => list[Math.floor(Math.random() * list.length)];

export function asiaQuery() {
  const regionCode = any(Object.keys(WORDS));
  const q = any(WORDS[regionCode]);
  const [from, to] = any(WINDOWS);
  return {
    key: `${regionCode} ${q} ${from.slice(0, 7)}`,
    params: {
      q, regionCode, relevanceLanguage: LANGUAGE[regionCode],
      publishedAfter: `${from}T00:00:00Z`, publishedBefore: `${to}T00:00:00Z`,
    },
  };
}
