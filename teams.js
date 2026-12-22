// أسماء الأندية بالعربي. أي نادي غير موجود هنا يظهر باسمه الإنجليزي.
const TEAMS = {
  "arsenal": "أرسنال", "aston villa": "أستون فيلا", "afc bournemouth": "بورنموث", "bournemouth": "بورنموث", "brentford": "برينتفورد",
  "brighton & hove albion": "برايتون", "burnley": "بيرنلي", "chelsea": "تشيلسي", "crystal palace": "كريستال بالاس", "everton": "إيفرتون",
  "fulham": "فولهام", "leeds united": "ليدز", "liverpool": "ليفربول", "manchester city": "مان سيتي", "manchester united": "مان يونايتد",
  "newcastle united": "نيوكاسل", "nottingham forest": "نوتنغهام", "sunderland": "سندرلاند", "tottenham hotspur": "توتنهام",
  "west ham united": "وست هام", "wolverhampton wanderers": "وولفز", "leicester city": "ليستر", "ipswich town": "إيبسويتش",
  "southampton": "ساوثهامبتون", "coventry city": "كوفنتري", "middlesbrough": "ميدلزبره", "hull city": "هال سيتي", "millwall": "ميلوول",
  "sheffield united": "شيفيلد يونايتد", "norwich city": "نورويتش", "wrexham": "ريكسهام", "derby county": "ديربي كاونتي", "watford": "واتفورد",
  "al hilal": "الهلال", "al nassr": "النصر", "al ittihad": "الاتحاد", "al ahli": "الأهلي", "al qadsiah": "القادسية", "al ettifaq": "الاتفاق",
  "al taawoun": "التعاون", "al fateh": "الفتح", "al fayha": "الفيحاء", "al feiha": "الفيحاء", "al khaleej": "الخليج", "al khaleej saihat": "الخليج",
  "al kholood": "الخلود", "al okhdood": "الأخدود", "al riyadh": "الرياض", "al shabab": "الشباب", "damac": "ضمك", "al hazem": "الحزم", "al hazm": "الحزم",
  "al najma": "النجمة", "neom": "نيوم", "neom sc": "نيوم", "al wehda": "الوحدة", "al raed": "الرائد", "abha": "أبها", "al diraiyah": "الدرعية", "al diriyah": "الدرعية",
  "al faisaly": "الفيصلي", "al ula": "العلا", "al orobah": "العروبة", "al tai": "الطائي", "al batin": "الباطن", "al adalah": "العدالة", "al jabalain": "الجبلين",
  "barcelona": "برشلونة", "real madrid": "ريال مدريد", "atletico madrid": "أتلتيكو مدريد", "athletic club": "أتلتيك بلباو", "real sociedad": "ريال سوسييداد",
  "real betis": "ريال بيتيس", "sevilla": "إشبيلية", "valencia": "فالنسيا", "villarreal": "فياريال", "celta vigo": "سيلتا فيغو", "osasuna": "أوساسونا",
  "rayo vallecano": "رايو فاييكانو", "getafe": "خيتافي", "girona": "جيرونا", "espanyol": "إسبانيول", "mallorca": "مايوركا", "alaves": "ألافيس",
  "deportivo alaves": "ألافيس", "levante": "ليفانتي", "elche": "إلتشي", "real oviedo": "ريال أوفييدو", "racing santander": "راسينغ سانتاندير", "racing": "راسينغ سانتاندير",
  "deportivo la coruna": "ديبورتيفو لاكورونيا", "malaga": "ملقا", "almeria": "ألميريا", "las palmas": "لاس بالماس", "leganes": "ليغانيس", "real valladolid": "بلد الوليد",
  "sporting gijon": "سبورتينغ خيخون", "cadiz": "قادش", "castellon": "كاستيون", "burgos": "بورغوس",
  "al ain": "العين", "al duhail": "الدحيل", "al sadd": "السد", "al gharafa": "الغرافة", "al rayyan": "الريان", "al wasl": "الوصل", "shabab al ahli": "شباب الأهلي",
  "shabab al ahli dubai": "شباب الأهلي", "al wahda": "الوحدة الإماراتي", "sharjah": "الشارقة", "al jazira": "الجزيرة", "al shorta": "الشرطة", "al quwa al jawiya": "القوة الجوية",
  "persepolis": "برسبوليس", "esteghlal": "الاستقلال", "tractor": "تراكتور", "sepahan": "سباهان", "nasaf": "ناساف", "nasaf qarshi": "ناساف", "pakhtakor": "باختاكور",
  "bayern munich": "بايرن ميونخ", "borussia dortmund": "دورتموند", "bayer leverkusen": "ليفركوزن", "rb leipzig": "لايبزيغ", "vfb stuttgart": "شتوتغارت", "eintracht frankfurt": "فرانكفورت",
  "paris saint germain": "باريس سان جيرمان", "marseille": "مارسيليا", "monaco": "موناكو", "as monaco": "موناكو", "lyon": "ليون", "lille": "ليل", "lens": "لانس",
  "juventus": "يوفنتوس", "internazionale": "إنتر ميلان", "ac milan": "ميلان", "napoli": "نابولي", "as roma": "روما", "atalanta": "أتالانتا", "como": "كومو", "bologna": "بولونيا",
  "benfica": "بنفيكا", "sporting cp": "سبورتينغ لشبونة", "fc porto": "بورتو", "porto": "بورتو", "ajax amsterdam": "أياكس", "ajax": "أياكس", "psv eindhoven": "آيندهوفن", "feyenoord rotterdam": "فينورد", "feyenoord": "فينورد",
  "club brugge": "كلوب بروج", "galatasaray": "غلطة سراي", "fenerbahce": "فنربخشة", "olympiacos": "أولمبياكوس", "celtic": "سلتيك", "slavia prague": "سلافيا براغ", "sparta prague": "سبارتا براغ",
  "shakhtar donetsk": "شاختار", "fc copenhagen": "كوبنهاغن", "bodo/glimt": "بودو غليمت", "qarabag": "قره باغ", "red star belgrade": "النجم الأحمر", "union st. gilloise": "سان جيلواز", "deportivo": "ديبورتيفو لاكورونيا", "lask linz": "لاسك لينز", "ce europa": "أوروبا", "al shamal": "الشمال", "neftchi fergana": "نفطشي فرغانة", "tbd": "يتحدد لاحقا",
};
const LEAGUES = {
  "eng.1": ["الدوري الإنجليزي", "eng"], "ksa.1": ["الدوري السعودي", "ksa"], "ksa.kings.cup": ["كأس الملك", "ksa"], 
  "afc.champions": ["نخبة آسيا", "ksa"], "afc.cup": ["أبطال آسيا 2", "ksa"], "esp.1": ["الدوري الإسباني", "esp"], "esp.copa_del_rey": ["كأس الملك الإسباني", "esp"],
  "esp.super_cup": ["السوبر الإسباني", "esp"], "uefa.champions": ["أبطال أوروبا", "esp"], "uefa.super_cup": ["السوبر الأوروبي", "esp"], "fifa.intercontinental_cup": ["كأس القارات للأندية", "esp"],
};
const teamKey = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/-/g, " ").replace(/\s+/g, " ").trim();
const teamName = (s) => TEAMS[teamKey(s)] || TEAMS[teamKey(s).replace(/\b(fc|sfc|saudi|cf)\b/g, "").replace(/\s+/g, " ").trim()] || s;
