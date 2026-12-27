import { spokenFood } from './spoken-food.js'
import { parse } from './food-request.js'

// Only whole commands can select, edit, track or approve. Never translate a
// fragment such as "yes" inside a longer instruction into authorization.
const commands = new Map()
function aliases(value, words) {
  for (const word of words.split('|')) commands.set(word, value)
}
aliases('yes', 'हाँ|हां|जी हाँ|जी हां|हो|होय|हो करा|हाँ ऑर्डर करो|हो ऑर्डर करा')
aliases('no', 'नहीं|नको|नाही|थांबा|रुको|नहीं धन्यवाद|नको धन्यवाद')
aliases(
  'read my options',
  'पर्याय वाचा|पर्याय दाखवा|विकल्प बताओ|विकल्प पढ़ो|और क्या है|आणखी काय आहे|aur kya hai',
)
aliases(
  'which is cheapest',
  'सबसे सस्ता|सबसे सस्ता कौन सा है|सबसे सस्ता कौन सा|सगळ्यात स्वस्त कोणता|सर्वात स्वस्त कोणता|सर्वात स्वस्त|sabse sasta|sabse sasta kaunsa hai',
)
aliases(
  'which is fastest',
  'सबसे जल्दी कौन सा आएगा|सबसे जल्दी|लवकर कोणता येईल|सगळ्यात लवकर कोणता|sabse jaldi',
)
aliases('which is least spicy', 'सबसे कम तीखा|सर्वात कमी तिखट|सबसे कम तीखा कौन सा है')
aliases('less spicy', 'कम तीखा करो|कमी तिखट करा|थोड़ा कम तीखा|kam teekha karo')
aliases(
  'how much is left',
  'किती पैसे उरले|किती उरले|किती झाले|किती पैसे झाले|कितने पैसे बचे|कितना हुआ|कितना बचा|कितना बाकी है|कुल कितना है',
)
aliases('how long will it take', 'किती वेळ लागेल|कितना समय लगेगा|कितनी देर लगेगी|कब आएगा|कधी येईल')
aliases(
  'review cart',
  'कार्ट दाखवा|कार्ट दिखाओ|कार्ट में क्या है|कार्टमध्ये काय आहे|बिल दिखाओ|बिल दाखवा',
)
aliases(
  'track my order',
  'मेरी ऑर्डर कहाँ है|मेरा ऑर्डर कहां है|मेरा ऑर्डर कहाँ है|माझी ऑर्डर कुठे आहे|ऑर्डर कुठे आहे|ऑर्डर कहाँ है|order kahan hai|ऑर्डर ट्रैक करो',
)
aliases('my usual', 'मेरी पिछली ऑर्डर|मेरा पिछला ऑर्डर|माझी मागची ऑर्डर|नेहमीची ऑर्डर')
aliases('clear cart', 'कार्ट खाली करो|कार्ट रिकामी करा|कार्ट रिकामे करा')
aliases('option 1', 'पहला|पहिला|पहला विकल्प|पहिला पर्याय|पहला वाला|pehla wala')
aliases('option 2', 'दूसरा|दुसरा|दूसरा विकल्प|दुसरा पर्याय|दूसरा वाला|dusra wala')
aliases('option 3', 'तीसरा|तिसरा|तीसरा विकल्प|तिसरा पर्याय|तीसरा वाला|teesra wala')

const words = new Map()
for (const [term, forms] of Object.entries({
  1: 'एक|ek',
  2: 'दो|दोन|don',
  3: 'तीन|teen',
  4: 'चार|chaar',
  5: 'पांच|पाँच|पाच',
  6: 'छह|सहा',
  7: 'सात',
  8: 'आठ',
  9: 'नऊ|नौ',
  10: 'दस|दहा',
  dosa: 'डोसा|डोसे|दोसा|दोसे|dose',
  masala: 'मसाला',
  paneer: 'पनीर',
  biryani: 'बिरयानी|बिर्याणी|बिर्यानी',
  chicken: 'चिकन',
  idli: 'इडली|इडल्या',
  thali: 'थाली|थाळी',
  paratha: 'पराठा|पराठे',
  salad: 'सलाद|सॅलड',
  rice: 'राइस|भात|चावल',
  fried: 'फ्राइड|फ्राईड',
  noodles: 'नूडल्स|नूडल',
  vada: 'वडा|वड़ा',
  pav: 'पाव',
  bhaji: 'भाजी',
  roll: 'रोल',
  upma: 'उपमा',
  bhel: 'भेळ|भेल',
  puri: 'पुरी',
  chilli: 'चिली',
  tikka: 'टिक्का',
  chinese: 'चायनीज|चाइनीज|चाइनीज़',
  dessert: 'मिठाई|गोड|मीठा|डेजर्ट',
  lunch: 'लंच',
  dinner: 'डिनर',
  breakfast: 'नाश्ता',
  meal: 'जेवण|खाना|भोजन|जेवायला|खायला|खाने|khana|jevan',
  vegetarian: 'शाकाहारी|वेज|शाकाहार|शाकाहारीच',
  jain: 'जैन',
  spicy: 'तीखा|तीखी|तीखे|तिखट|झणझणीत|चटपटा|tikhat',
  mild: 'हल्का|हल्का सा|हलका|हलकं|सौम्य',
  something: 'कुछ|काही|काहीतरी|काहीही',
  show: 'दाखवा|दाखव|दिखाओ|बताओ|सुचवा|दिखाइए|dikhao|dakhva|batao',
  options: 'पर्याय|विकल्प|ऑप्शन',
  order: 'ऑर्डर|मंगाओ|मंगवा|मागवा|मागव|भेजो|लाओ|मंगवाओ|mangao',
  add: 'जोड़ो|टाका',
  please: 'कृपया|प्लीज|प्लिज',
  peanut:
    'मूंगफली|मूँगफली|मूंगफलीची|शेंगदाणे|शेंगदाणा|शेंगदाण्याची|शेंगदाणेही|moongfali|mungfali|shengdane|shengdana',
  milk: 'दूध|दुधाची|doodh',
  dairy: 'डेयरी|दुग्धजन्य|दुग्धपदार्थ',
  egg: 'अंडा|अंडे|अंडी|अंड्याची|anda',
  gluten: 'ग्लूटेन|ग्लुटेन',
  soy: 'सोया|सोयाबीन',
  nuts: 'नट्स',
  cashew: 'काजू',
  almond: 'बदाम|बादाम',
  fish: 'मछली|मासे',
  wheat: 'गेहूं|गहू',
  prawn: 'झींगा|कोळंबी',
  without: 'बिना|विना|bina',
  and: 'और|आणि|aur',
  minutes: 'मिनट|मिनटों|मिनिट|मिनिटे|मिनिटांत|मिनिटात|मिनिटांच्या',
  '': 'मुझे|मेरे|लिए|मला|माझ्यासाठी|पाहिजे|पाहिजेत|हवंय|किमतीत|pahije|हवा|हवी|हवे|हवं|चाहिए|चाहिये|करो|करा|कर|द्या|चाहता|चाहती|हूँ|हूं|मैं|मी|आहे|आहेत|है|के|का|की|में|मध्ये|आत|एकदम|जरा|जल्दी|थोडं|प्लेट|प्लेट्स|वाला|वाली|एकूण|mujhe|mala|hava|havi|ke|mein|chahiye|karo|kara|dya',
})) {
  for (const word of forms.split('|')) words.set(word, term)
}

const devanagari = /\p{Script=Devanagari}/u
const marathi =
  /मला|माझ|शेंग|तिखट|पाहिजे|जेव|हवी|हवा|दाख|दोन|किती|पहिला|पर्याय|झाल|करा|नको|नाही|कुठे|रुपयां|आहे|मराठी|स्वस्त|^हो(?: |$)|\b(?:mala|dakhva|shengdane|tikhat)\b/
const roman =
  /\b(?:mujhe|mala|moongfali|mungfali|dikh[a]o|dakhva|shengdane|tikhat|mangao|khana|jevan|batao)\b/
const strip = (value) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/u, '')
    .replace(/\s+/g, ' ')
const digits = (value) =>
  value
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')

function localCommand(text) {
  if (commands.has(text)) return commands.get(text)
  const selection = text.match(/^(?:पर्याय|विकल्प|ऑप्शन) (एक|दो|दोन|तीन|[123])$/)
  if (selection) return 'option ' + (words.get(selection[1]) || selection[1])
  const change = text.match(
    /^(?:(?:इसे|इसको|ते|हे) )?(\d{1,2}|एक|दो|दोन|तीन|चार|पाच|पांच|don|teen) (?:करा|करो|कर दो|kara|kar do)$/,
  )
  if (change) return 'make it ' + (words.get(change[1]) || change[1])
  const approval = text.match(
    /^(?:हाँ|हां|हो),? ₹?\s*(\d+) (?:रुपये का ऑर्डर करो|रुपयांची ऑर्डर करा|रुपये की दोबारा पुष्टि करो|रुपयांची पुन्हा पुष्टी करा)$/,
  )
  if (approval)
    return (
      'yes ' +
      (/दोबारा|पुन्हा/.test(text) ? 'confirm again' : 'place order') +
      ' for ' +
      approval[1]
    )
}

function food(text) {
  // Parse units before quantities. Reject multiple limits rather than picking one.
  // Sentence-final दो is an imperative in Hindi. Leading दो is a count.
  text = text
    .replace(/ (?:कर दो|दे दो|दो|de do|kar do)$/, '')
    .replace(
      /(\d+)\s*(?:रुपये (?:में|का|की)|रुपयात|रुपयांत|रुपयांच्या आत|रुपये|रुपयांपर्यंत)(?= |$)(?! (?:से कम|तक))/g,
      'within $1',
    )
  const limits = []
  text = text.replace(
    /₹?\s*(\d+)\s*(?:रुपये|रुपयों|रुपयांच्या|रुपयांत|रुपयात|रुपयां|रु\.?|rupaye|rupees)?\s*(से कम|पेक्षा कमी|के अंदर|च्या आत|आत|तक|पर्यंत|se kam|ke andar|मध्ये)(?![\p{L}\p{M}])/gu,
    (_, n, op) => {
      limits.push((/कम|कमी|kam/.test(op) ? 'under ' : 'within ') + n)
      return ' '
    },
  )
  if (limits.length > 1) return null
  text = text
    .replace(/(?:कम तीखा|कमी तिखट|कम मिर्च|बिना मिर्च|तिखट नको|kam tikhat|kam teekha)/g, ' mild ')
    .replace(/दोपहर का खाना|दुपारचे जेवण|दुपारचं जेवण/g, ' lunch ')
    .replace(/रात का खाना|रात्रीचे जेवण|रात्रीचं जेवण/g, ' dinner ')
    .replace(/(?:की एलर्जी है|से एलर्जी है|ची अ‍?ॅलर्जी आहे|अ‍?ॅलर्जी आहे)/g, ' allergy ')
    .replace(/[,।]/g, ' ')
  const tokens = text.trim().split(/\s+/).filter(Boolean)
  const mapped = tokens.map((t) => words.get(t) ?? t)
  const list = []
  for (let i = 0; i < mapped.length; i++) {
    const term = mapped[i]
    if (!term) continue
    if (
      ['नको', 'नका', 'allergy'].includes(mapped[i + 1]) ||
      (mapped[i + 1] === 'नहीं' && !/[a-z]/i.test(text))
    ) {
      if (!/^(peanut|milk|dairy|egg|gluten|soy|nuts|cashew|almond|fish|wheat|prawn)$/.test(term))
        return null
      list.push('without', term)
      i++
    } else list.push(term)
  }
  const ready = [...list, ...limits].join(' ')
  if (!ready || devanagari.test(ready) || /[^\x20-\x7e₹]/u.test(ready)) return null
  if ((ready.match(/(?:under|within|below|max|₹)\s*\d+/g) || []).length > 1) return null
  if ((ready.match(/\d+\s*(?:minutes?|mins?)\b/g) || []).length > 1) return null
  if (/\bmild\b/.test(ready) && /\bspicy\b/.test(ready)) return null
  const count = ready
    .replace(/\d+\s*minutes/g, '')
    .replace(/(?:under|within|below|max|₹)\s*\d+/g, '')
  if ((count.match(/\d+/g) || []).length > 1) return null
  const req = parse(ready)
  // Unknown modifiers must never be guessed by the general model.
  if (req.uncertain || req.unverified || req.multiple || req.swap) return null
  if (!req.filters.query && !req.filters.cuisine && !req.broad) return null
  return ready
}

export function understand(message, preference = 'auto', previous) {
  const text = digits(strip(message))
  const local = devanagari.test(text) || roman.test(text)
  const inferred = marathi.test(text) ? 'mr-IN' : local ? 'hi-IN' : undefined
  const locale = preference !== 'auto' ? preference : inferred || previous || 'en-IN'
  const requested = spokenFood(message)
  if (requested) return { locale, message: requested, local: true }
  const command = localCommand(text)
  if (command && command.startsWith('yes') && /[?？]/.test(message))
    return { locale, message: null }
  if (command) return { locale, message: command }
  if (!local) return { locale, message: digits(message) }
  return { locale, message: food(text), local: true }
}
