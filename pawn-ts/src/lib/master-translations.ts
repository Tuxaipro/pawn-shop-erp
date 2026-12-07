/**
 * Default names of the standard categories and ornament types in Malayalam, Kannada, Telugu
 * and Hindi. Machine-assisted: a native speaker who knows the trade should check them; shops
 * can edit each name in Masters. Item-level names fall back to English until added.
 */
export const MASTER_NAMES: Record<string, { ml: string; kn: string; te: string; hi: string }> = {
  Gold: { ml: 'സ്വർണം', kn: 'ಚಿನ್ನ', te: 'బంగారం', hi: 'सोना' },
  Silver: { ml: 'വെള്ളി', kn: 'ಬೆಳ್ಳಿ', te: 'వెండి', hi: 'चाँदी' },
  Amulet: { ml: 'ഏലസ്സ്', kn: 'ತಾಯಿತ', te: 'తాయెత్తు', hi: 'ताबीज़' },
  Anklet: { ml: 'പാദസരം', kn: 'ಕಾಲ್ಗೆಜ್ಜೆ', te: 'పట్టీలు', hi: 'पायल' },
  Bangle: { ml: 'വള', kn: 'ಬಳೆ', te: 'గాజు', hi: 'चूड़ी' },
  Bowl: { ml: 'കിണ്ണം', kn: 'ಬಟ್ಟಲು', te: 'గిన్నె', hi: 'कटोरी' },
  Bracelet: { ml: 'കൈച്ചെയിൻ', kn: 'ಕೈಕಡಗ', te: 'బ్రేస్‌లెట్', hi: 'ब्रेसलेट' },
  Chain: { ml: 'മാല', kn: 'ಸರ', te: 'గొలుసు', hi: 'चेन' },
  Cup: { ml: 'കപ്പ്', kn: 'ಲೋಟ', te: 'కప్పు', hi: 'प्याला' },
  'Dollar Pendant': { ml: 'ലോക്കറ്റ്', kn: 'ಡಾಲರ್ ಪೆಂಡೆಂಟ್', te: 'డాలర్ లాకెట్', hi: 'लॉकेट' },
  'Ear Ornament': { ml: 'കാതാഭരണം', kn: 'ಕಿವಿ ಆಭರಣ', te: 'చెవి ఆభరణం', hi: 'कान का गहना' },
  Earring: { ml: 'കമ്മൽ', kn: 'ಓಲೆ', te: 'చెవిపోగు', hi: 'झुमका / बाली' },
  'Gold Bar': { ml: 'സ്വർണക്കട്ടി', kn: 'ಚಿನ್ನದ ಗಟ್ಟಿ', te: 'బంగారు కడ్డీ', hi: 'सोने की ईंट' },
  'Gold Coin': { ml: 'സ്വർണനാണയം', kn: 'ಚಿನ್ನದ ನಾಣ್ಯ', te: 'బంగారు నాణెం', hi: 'सोने का सिक्का' },
  'Heavy Ear Ornament': { ml: 'ഭാരമുള്ള കാതാഭരണം', kn: 'ಭಾರಿ ಕಿವಿ ಆಭರಣ', te: 'బరువైన చెవి ఆభరణం', hi: 'भारी कान का गहना' },
  Lamp: { ml: 'വിളക്ക്', kn: 'ದೀಪ', te: 'దీపం', hi: 'दीया' },
  Mattal: { ml: 'മാട്ടൽ', kn: 'ಮಾಟಲ್', te: 'మాటీలు', hi: 'मट्टल' },
  Necklace: { ml: 'നെക്ലേസ്', kn: 'ನೆಕ್ಲೆಸ್', te: 'నెక్లెస్', hi: 'हार' },
  'Nose Stud': { ml: 'മൂക്കുത്തി', kn: 'ಮೂಗುತಿ', te: 'ముక్కుపుడక', hi: 'नथ' },
  Plate: { ml: 'തട്ട്', kn: 'ತಟ್ಟೆ', te: 'పళ్ళెం', hi: 'थाली' },
  Ring: { ml: 'മോതിരം', kn: 'ಉಂಗುರ', te: 'ఉంగరం', hi: 'अंगूठी' },
  'Silver Bar': { ml: 'വെള്ളിക്കട്ടി', kn: 'ಬೆಳ್ಳಿ ಗಟ್ಟಿ', te: 'వెండి కడ్డీ', hi: 'चाँदी की ईंट' },
  'Silver Coin': { ml: 'വെള്ളിനാണയം', kn: 'ಬೆಳ್ಳಿ ನಾಣ್ಯ', te: 'వెండి నాణెం', hi: 'चाँदी का सिक्का' },
  Spoon: { ml: 'സ്പൂൺ', kn: 'ಚಮಚ', te: 'చెంచా', hi: 'चम्मच' },
  'Thali Pendant': { ml: 'താലി', kn: 'ತಾಳಿ', te: 'తాళి', hi: 'मंगलसूत्र' },
  'Toe Ring (Metti)': { ml: 'മിഞ്ചി', kn: 'ಕಾಲುಂಗುರ', te: 'మెట్టెలు', hi: 'बिछिया' },
};

/** Purity names (fixed codes 1–4). */
export const PURITY_NAMES: Record<number, { ml: string; kn: string; te: string; hi: string }> = {
  1: { ml: 'KDM 916', kn: 'KDM 916', te: 'KDM 916', hi: 'KDM 916' },
  2: { ml: 'സാധാരണ', kn: 'ಸಾಮಾನ್ಯ', te: 'సాధారణ', hi: 'साधारण' },
  3: { ml: 'ഹാൾമാർക്ക്', kn: 'ಹಾಲ್‌ಮಾರ್ಕ್', te: 'హాల్‌మార్క్', hi: 'हॉलमार्क' },
  4: { ml: 'വെള്ളി', kn: 'ಬೆಳ್ಳಿ', te: 'వెండి', hi: 'चाँदी' },
};
