import type { CommodityId } from '@/data/types'

export type AppLanguage = 'en' | 'hi' | 'mr'

export const LANGUAGE_LABELS: Record<AppLanguage, string> = {
  en: 'English',
  hi: 'हिन्दी',
  mr: 'मराठी',
}

export const CROP_NAMES_I18N: Record<AppLanguage, Record<CommodityId, string>> = {
  en: {
    soybean: 'Soybean',
    wheat: 'Wheat',
    cotton: 'Cotton',
    maize: 'Maize',
    tur: 'Tur (Arhar)',
    chana: 'Chana (Gram)',
  },
  hi: {
    soybean: 'सोयाबीन',
    wheat: 'गेहूं',
    cotton: 'कपास',
    maize: 'मक्का',
    tur: 'तूर (अरहर)',
    chana: 'चना',
  },
  mr: {
    soybean: 'सोयाबीन',
    wheat: 'गहू',
    cotton: 'कापूस',
    maize: 'मका',
    tur: 'तूर',
    chana: 'हरभरा',
  },
}

interface UiTranslations {
  brandTagline: string
  nav: {
    overview: string
    mandis: string
    trends: string
    forecast: string
    advisor: string
    trust: string
    simulator: string
  }
  roleLabel: string
  roles: {
    Farmer: string
    Trader: string
    Procurement: string
  }
  freshnessBadge: string
  historicalBanner: string
  overview: {
    greetingFarmer: string
    greetingTrader: string
    greetingProcurement: string
    subtitle: string
    selectCrop: string
    selectDistrict: string
    selectMandi: string
    allDistricts: string
    allMandis: string
    latestPriceLabel: string
    trendSummaryLabel: string
    bestMandiLabel: string
    forecastLabel: string
    insightTitle: string
    exploreMandisCta: string
    askAdvisorCta: string
    viewTrendsCta: string
    openForecastCta: string
    openSimulatorCta: string
    noForecastOtherCrop: string
    observedOn: string
    modalPriceTooltip: string
    mspTooltip: string
    forecastHorizonTooltip: string
  }
  mandis: {
    title: string
    subtitle: string
    searchPlaceholder: string
    varietyWarning: string
    calcToggle: string
  }
  trends: {
    title: string
    subtitle: string
    historicalNotice: string
  }
  forecast: {
    title: string
    subtitle: string
    horizonNotice: string
    otherCropTitle: string
    otherCropBody: string
  }
  trust: {
    title: string
    subtitle: string
  }
}

export const TRANSLATIONS: Record<AppLanguage, UiTranslations> = {
  en: {
    brandTagline: 'Market Decision Desk',
    nav: {
      overview: 'Overview',
      mandis: 'Mandi Explorer',
      trends: 'Price Trends',
      forecast: 'AI Forecast',
      advisor: 'AI Advisor',
      trust: 'About Data',
      simulator: 'Hold vs Sell ROI',
    },
    roleLabel: 'View As',
    roles: {
      Farmer: 'Farmer',
      Trader: 'Trader',
      Procurement: 'Agency',
    },
    freshnessBadge: 'Historical AGMARKNET (2015–2025)',
    historicalBanner:
      'Showing verified historical Maharashtra mandi records (latest available date shown below). Not live intraday ticker quotes; arrival quantities are excluded as unavailable in source.',
    overview: {
      greetingFarmer: 'Make a confident selling decision with verified mandi data',
      greetingTrader: 'Compare Maharashtra APMC spreads and historical momentum',
      greetingProcurement: 'Monitor benchmark modal prices against statutory MSP floors',
      subtitle: 'Choose your crop and district to see the latest recorded price, best mandi, and forecast.',
      selectCrop: 'Crop',
      selectDistrict: 'District',
      selectMandi: 'Mandi',
      allDistricts: 'All Maharashtra Districts',
      allMandis: 'All Available Mandis',
      latestPriceLabel: 'Latest Recorded Price',
      trendSummaryLabel: '30-Day Price Movement',
      bestMandiLabel: 'Best Recorded Mandi Rate',
      forecastLabel: 'Available Forecast',
      insightTitle: 'Market Summary & Suggested Next Step',
      exploreMandisCta: 'Compare All Mandis',
      askAdvisorCta: 'Ask AI Advisor',
      viewTrendsCta: 'Inspect Price Trends',
      openForecastCta: 'View Soybean Forecast',
      openSimulatorCta: 'Hold vs Sell Calculator',
      noForecastOtherCrop:
        'No trained ML forecast for this crop yet — verified historical price trends and mandi comparisons are available.',
      observedOn: 'Observed on',
      modalPriceTooltip:
        'Modal Price is the most common trading rate (₹ per quintal / 100 kg) recorded at that mandi on the observation date.',
      mspTooltip:
        'Minimum Support Price (MSP) is the government procurement benchmark per quintal for eligible Fair Average Quality (FAQ) lots.',
      forecastHorizonTooltip:
        'Predicts the next available market observation within 1–7 calendar days from the origin date — not a guaranteed fixed 7-day calendar prediction.',
    },
    mandis: {
      title: 'Compare Mandis & Varieties',
      subtitle: 'Search verified Maharashtra APMCs, inspect recorded variety quotes, and estimate net take-home.',
      searchPlaceholder: 'Search mandi name, district, or APMC code...',
      varietyWarning:
        'Quality & Variety Note: Mandi lots differ by variety and grade (such as FAQ vs Non-FAQ). Check the variety breakdown below before comparing rates across markets.',
      calcToggle: 'Estimate Net Take-Home',
    },
    trends: {
      title: 'Historical Price Trends',
      subtitle: 'Explore 7-day to 1-year modal, minimum, and maximum mandi price history.',
      historicalNotice:
        'Historical observations only (AGMARKNET 2015–2025). Missing min/max prices remain blank; arrival volume is not available in this dataset.',
    },
    forecast: {
      title: 'Soybean XGBoost Forecast',
      subtitle: 'Leakage-free next-observation price projection for eligible Tier-1 & Tier-2 Maharashtra mandis.',
      horizonNotice:
        'Horizon Definition: Predicts the next available market quote within 1–7 calendar days from the forecast origin date (NOT a fixed 7-day calendar guarantee).',
      otherCropTitle: 'Forecast Not Trained for This Crop',
      otherCropBody:
        'Only Maharashtra Soybean has a validated XGBoost forecasting model. We never display synthetic or unverified predictions for other commodities.',
    },
    trust: {
      title: 'Data Sources, Coverage & Model Trust',
      subtitle: 'Transparent record of what our data covers, how forecasts work, and current limitations.',
    },
  },
  hi: {
    brandTagline: 'बाज़ार निर्णय मंच',
    nav: {
      overview: 'अवलोकन',
      mandis: 'मंडी खोजें',
      trends: 'भाव रुझान',
      forecast: 'AI पूर्वानुमान',
      advisor: 'AI सलाहकार',
      trust: 'डेटा जानकारी',
      simulator: 'बिक्री बनाम भंडारण',
    },
    roleLabel: 'उपयोगकर्ता भूमिका',
    roles: {
      Farmer: 'किसान',
      Trader: 'व्यापारी',
      Procurement: 'खरीद एजेंसी',
    },
    freshnessBadge: 'ऐतिहासिक AGMARKNET (2015–2025)',
    historicalBanner:
      'यहाँ सत्यापित ऐतिहासिक महाराष्ट्र मंडी रिकॉर्ड दिखाए गए हैं (ताज़ा उपलब्ध तारीख नीचे देखें)। यह आज का लाइव भाव नहीं है; स्रोत में आवक मात्रा उपलब्ध नहीं है।',
    overview: {
      greetingFarmer: 'सत्यापित मंडी भाव के आधार पर सही बिक्री निर्णय लें',
      greetingTrader: 'महाराष्ट्र एपीएमसी मंडियों के भाव और अंतर की तुलना करें',
      greetingProcurement: 'न्यूनतम समर्थन मूल्य (MSP) की तुलना में मंडी भाव देखें',
      subtitle: 'अपनी फसल और जिला चुनें ताकि ताज़ा दर्ज भाव, बेहतर मंडी और पूर्वानुमान देख सकें।',
      selectCrop: 'फसल चुनें',
      selectDistrict: 'जिला',
      selectMandi: 'मंडी',
      allDistricts: 'सभी महाराष्ट्र जिले',
      allMandis: 'सभी उपलब्ध मंडियाँ',
      latestPriceLabel: 'ताज़ा दर्ज मोडल भाव',
      trendSummaryLabel: '30-दिन का भाव बदलाव',
      bestMandiLabel: 'सबसे बेहतर मंडी दर',
      forecastLabel: 'उपलब्ध पूर्वानुमान',
      insightTitle: 'बाज़ार सारांश और अगला कदम',
      exploreMandisCta: 'सभी मंडियाँ देखें',
      askAdvisorCta: 'AI सलाहकार से पूछें',
      viewTrendsCta: 'भाव इतिहास देखें',
      openForecastCta: 'सोयाबीन पूर्वानुमान देखें',
      openSimulatorCta: 'खर्च व मुनाफ़ा कैलकुलेटर',
      noForecastOtherCrop:
        'इस फसल के लिए अभी ML पूर्वानुमान मॉडल उपलब्ध नहीं है — ऐतिहासिक भाव रुझान और मंडी तुलना देखें।',
      observedOn: 'तिथि',
      modalPriceTooltip: 'मोडल भाव (₹ प्रति क्विंटल) उस दिन मंडी में सबसे अधिक प्रचलित व्यापारिक दर को दर्शाता है।',
      mspTooltip: 'MSP सरकार द्वारा निर्धारित न्यूनतम समर्थन मूल्य (₹/क्विंटल) है।',
      forecastHorizonTooltip:
        'यह अगले 1–7 कैलेंडर दिनों में आने वाले अगले उपलब्ध मंडी दिन का अनुमान बताता है — निश्चित 7वें दिन की गारंटी नहीं है।',
    },
    mandis: {
      title: 'मंडी और किस्म तुलना',
      subtitle: 'सत्यापित महाराष्ट्र मंडियों के भाव खोजें और खर्च घटाकर शुद्ध प्राप्ति की गणना करें।',
      searchPlaceholder: 'मंडी का नाम, जिला या APMC कोड खोजें...',
      varietyWarning:
        'गुणवत्ता और किस्म सूचना: अलग-अलग मंडियों में किस्म और ग्रेड (जैसे FAQ / Non-FAQ) अलग हो सकते हैं। तुलना से पहले किस्म जांचें।',
      calcToggle: 'शुद्ध प्राप्ति कैलकुलेटर',
    },
    trends: {
      title: 'ऐतिहासिक भाव रुझान',
      subtitle: '7 दिन से 1 वर्ष तक के मोडल, न्यूनतम और अधिकतम भाव का इतिहास देखें।',
      historicalNotice:
        'केवल ऐतिहासिक डेटा (AGMARKNET 2015–2025)। अनुपलब्ध आवक या न्यूनतम/अधिकतम डेटा को काल्पनिक रूप से नहीं भरा गया है।',
    },
    forecast: {
      title: 'सोयाबीन XGBoost पूर्वानुमान',
      subtitle: 'महाराष्ट्र की पात्र टियर-1/टियर-2 मंडियों के लिए अगले उपलब्ध मंडी दिन का मॉडल अनुमान।',
      horizonNotice:
        'अवधि स्पष्टता: यह मॉडल पिछली दर्ज तिथि से अगले 1–7 कैलेंडर दिनों के भीतर अगले उपलब्ध बाज़ार भाव का अनुमान देता है।',
      otherCropTitle: 'इस फसल के लिए पूर्वानुमान उपलब्ध नहीं है',
      otherCropBody:
        'फिलहाल केवल महाराष्ट्र सोयाबीन के लिए प्रशिक्षित XGBoost मॉडल उपलब्ध है। अन्य फसलों के लिए नकली पूर्वानुमान नहीं दिखाया जाता।',
    },
    trust: {
      title: 'डेटा स्रोत, कवरेज और सीमाएँ',
      subtitle: 'डेटा कहाँ से आता है, मॉडल क्या करता है और इसकी वास्तविक सीमाएँ क्या हैं।',
    },
  },
  mr: {
    brandTagline: 'कृषी बाजार निर्णय केंद्र',
    nav: {
      overview: 'मुख्य आढावा',
      mandis: 'बाजार समिती पहा',
      trends: 'दर कल',
      forecast: 'AI अंदाज',
      advisor: 'AI सल्लागार',
      trust: 'डेटा माहिती',
      simulator: 'विक्री व साठवणूक गणित',
    },
    roleLabel: 'वापरकर्ता',
    roles: {
      Farmer: 'शेतकरी',
      Trader: 'व्यापारी',
      Procurement: 'खरेदी संस्था',
    },
    freshnessBadge: 'ऐतिहासिक AGMARKNET (2015–2025)',
    historicalBanner:
      'येथे महाराष्ट्रातील सत्यापित ऐतिहासिक बाजार समिती नोंदी दिल्या आहेत (शेवटची उपलब्ध तारीख खाली पहा). हे आजचे थेट दर नाहीत; मूळ डेटामध्ये आवक प्रमाण उपलब्ध नाही.',
    overview: {
      greetingFarmer: 'सत्यापित बाजारभावावरून विक्रीचा योग्य निर्णय घ्या',
      greetingTrader: 'महाराष्ट्रातील बाजार समित्यांचे दर आणि तफावत तपासा',
      greetingProcurement: 'हमीभाव (MSP) आणि बाजारदरांची तुलना पहा',
      subtitle: 'पिक आणि जिल्हा निवडा — शेवटचा नोंदलेला दर, उत्तम बाजार समिती आणि उपलब्ध अंदाज पहा.',
      selectCrop: 'पीक निवडा',
      selectDistrict: 'जिल्हा',
      selectMandi: 'बाजार समिती',
      allDistricts: 'सर्व महाराष्ट्र जिल्हे',
      allMandis: 'सर्व उपलब्ध समित्या',
      latestPriceLabel: 'शेवटचा नोंदलेला सर्वसाधारण दर',
      trendSummaryLabel: '30 दिवसांतील बदल',
      bestMandiLabel: 'सर्वाधिक नोंदलेला बाजारदर',
      forecastLabel: 'उपलब्ध दर अंदाज',
      insightTitle: 'बाजार सारांश आणि पुढील पाऊल',
      exploreMandisCta: 'सर्व समित्या पहा',
      askAdvisorCta: 'AI सल्लागाराशी बोला',
      viewTrendsCta: 'दराचा इतिहास पहा',
      openForecastCta: 'सोयाबीन अंदाज पहा',
      openSimulatorCta: 'खर्च व निव्वळ उत्पन्न हिशोब',
      noForecastOtherCrop:
        'या पिकासाठी अद्याप ML अंदाज मॉडेल तयार नाही — ऐतिहासिक दर व बाजार तुलना उपलब्ध आहे.',
      observedOn: 'दिनांक',
      modalPriceTooltip:
        'सर्वसाधारण दर (Modal Price, ₹ प्रति क्विंटल) म्हणजे त्या दिवशी बाजार समितीत सर्वाधिक व्यवहार झालेला दर.',
      mspTooltip: 'MSP म्हणजे शासनाने ठरवलेला किमान आधारभूत हमीभाव (₹/क्विंटल).',
      forecastHorizonTooltip:
        'हा अंदाज मूळ तारखेपासून पुढील 1–7 दिवसांत येणाऱ्या पुढच्या उपलब्ध बाजार दिवसाचा आहे — ठराविक 7व्या दिवसाची खात्री नाही.',
    },
    mandis: {
      title: 'बाजार समिती व वाण तुलना',
      subtitle: 'महाराष्ट्रातील सत्यापित बाजार समित्या शोधा, वाणानुसार दर तपासा आणि वाहतूक खर्च वजा करून निव्वळ उत्पन्न काढा.',
      searchPlaceholder: 'समितीचे नाव, जिल्हा किंवा APMC कोड शोधा...',
      varietyWarning:
        'वाण व प्रतवारी सूचना: विविध बाजार समित्यांमध्ये वाण आणि प्रत (उदा. FAQ / Non-FAQ) वेगळी असू शकते. तुलना करताना वाण नक्की तपासा.',
      calcToggle: 'निव्वळ उत्पन्न हिशोब',
    },
    trends: {
      title: 'ऐतिहासिक दर कल',
      subtitle: '7 दिवसांपासून 1 वर्षापर्यंतचे सर्वसाधारण, किमान आणि कमाल दर पहा.',
      historicalNotice:
        'फक्त ऐतिहासिक AGMARKNET नोंदी (2015–2025). गहाळ किमान/कमाल दर किंवा आवक खोटी भरलेली नाही.',
    },
    forecast: {
      title: 'सोयाबीन XGBoost दर अंदाज',
      subtitle: 'महाराष्ट्रातील पात्र टियर-1 व टियर-2 समित्यांसाठी पुढील उपलब्ध बाजार दिवसाचा अंदाज.',
      horizonNotice:
        'अंदाज मर्यादा: हा मॉडेल शेवटच्या नोंदलेल्या तारखेपासून 1–7 दिवसांच्या आतील पुढच्या उपलब्ध बाजार दिवसाचा अंदाज देतो.',
      otherCropTitle: 'या पिकासाठी अंदाज उपलब्ध नाही',
      otherCropBody:
        'सध्या केवळ महाराष्ट्र सोयाबीनसाठी प्रशिक्षित XGBoost मॉडेल उपलब्ध आहे. इतर पिकांसाठी कोणतेही खोटे अंदाज दाखवले जात नाहीत.',
    },
    trust: {
      title: 'डेटा स्रोत, व्याप्ती आणि विश्वासार्हता',
      subtitle: 'डेटा कोठून येतो, अंदाज कसे काम करतात आणि सध्याच्या मर्यादा काय आहेत.',
    },
  },
}
