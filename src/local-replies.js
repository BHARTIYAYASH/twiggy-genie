import { phrases } from '../public/phrases.js'

const price = (n) => '₹' + n.toLocaleString('en-IN')
const stages = {
  PLACED: ['ऑर्डर दर्ज हुआ', 'ऑर्डर नोंदवली'],
  ACCEPTED: ['रेस्टोरेंट ने स्वीकार किया', 'रेस्टॉरंटने स्वीकारली'],
  PREPARING: ['खाना बन रहा है', 'जेवण तयार होत आहे'],
  OUT_FOR_DELIVERY: ['डिलीवरी के लिए निकल गया', 'डिलिव्हरीसाठी निघाली'],
  DELIVERED: ['डिलीवरी हो गई', 'डिलिव्हरी झाली'],
  CANCELLED: ['ऑर्डर रद्द हुआ', 'ऑर्डर रद्द झाली'],
}

// Render operational facts from commerce snapshots. Never translate a number,
// a menu identifier, a delivery address or a restaurant description with a model.
export function localReply(answer, cart, input, hint) {
  const { locale, message } = input
  if (locale === 'en-IN') return answer.text
  const p = phrases[locale]
  if (p) {
    const { kind, order, options, highlighted } = answer
    let body = answer.text
    if (kind === 'options' && options?.length) {
      body = options
        .flatMap(({ dish, quantity }, index) =>
          highlighted && !highlighted.includes(index)
            ? []
            : [
                p.option +
                  ' ' +
                  (index + 1) +
                  '. ' +
                  quantity +
                  ' × ' +
                  dish.name +
                  ' · ' +
                  price(dish.price * quantity) +
                  ' · ' +
                  dish.eta_minutes +
                  ' min.',
              ],
        )
        .join(' ')
    } else if (kind === 'preview' || kind === 'second') {
      body =
        cart.items.map((d) => d.quantity + ' × ' + d.name).join(', ') +
        ' · ' +
        cart.restaurant +
        ' · ' +
        cart.address +
        ' · ' +
        cart.eta_minutes +
        ' min. ' +
        p.total +
        ' ' +
        price(cart.total) +
        '.'
    } else if (kind === 'ordered')
      body = p.placed + ' · ' + order.restaurant + ' · ' + price(order.total)
    else if (kind === 'tracking')
      body = p.track + ' · ' + order.restaurant + ' · ' + order.status.replaceAll('_', ' ')
    else if (kind === 'paused' && hint) return hint
    return [hint, body].filter(Boolean).join(' ')
  }
  const mr = locale === 'mr-IN'
  const say = (hi, ma) => (mr ? ma : hi)
  const { kind, options, order } = answer
  const time = (minutes) => minutes + say(' मिनट', ' मिनिटे')
  if (kind === 'preview' || kind === 'second') {
    const lines = cart.items.map((d) => d.quantity + ' × ' + d.name).join(', ')
    const details =
      lines + ' · ' + cart.restaurant + ' · ' + cart.address + ' · ' + time(cart.eta_minutes) + '. '
    const amount =
      say('कुल ', 'एकूण ') +
      price(cart.total) +
      '. ' +
      price(cart.budget - cart.total) +
      say(' बाकी। ', ' शिल्लक. ')
    const warning = cart.requires_double_confirmation
      ? say(
          '₹2,000 से ऊपर दो बार पुष्टि ज़रूरी है। ',
          '₹2,000 पेक्षा जास्त रकमेसाठी दोनदा पुष्टी आवश्यक आहे. ',
        )
      : ''
    return (
      details +
      amount +
      warning +
      (kind === 'second'
        ? say('क्या आप फिर से पुष्टि करते हैं?', 'पुन्हा पुष्टी कराल का?')
        : say('क्या मैं ऑर्डर करूँ?', 'ऑर्डर करू का?'))
    )
  }
  if (kind === 'ordered')
    return (
      say('ऑर्डर दर्ज हो गया। ', 'ऑर्डर नोंदवली गेली. पुष्टी झाली. ') +
      order.restaurant +
      ' · ' +
      price(order.total) +
      '.'
    )
  if (kind === 'tracking')
    return order.restaurant + ' · ' + (stages[order.status]?.[mr ? 1 : 0] ?? order.status) + '.'
  if (kind === 'paused') return say('ठीक है, ऑर्डर नहीं किया।', 'ठीक आहे, ऑर्डर केली नाही.')
  if (kind === 'cleared') return say('कार्ट खाली है।', 'कार्ट रिकामी आहे.')
  if (kind === 'reset')
    return say('बजट सीमा फिर से ', 'बजेट मर्यादा पुन्हा ') + price(cart.budget) + '.'
  const choose = say('कौन सा विकल्प चुनें?', 'कोणता पर्याय निवडाल?')
  if (options?.length) {
    const metric = message?.match(/^which is (cheapest|fastest|least spicy)/)?.[1]
    const summary = metric
      ? {
          cheapest: say('सबसे सस्ता', 'सर्वात स्वस्त'),
          fastest: say('सबसे जल्दी', 'सर्वात लवकर'),
          'least spicy': say('सबसे कम तीखा', 'सर्वात कमी तिखट'),
        }[metric]
      : ''
    const best = answer.highlighted
    const list = options.flatMap(({ dish, restaurant, quantity }, i) => {
      if (best && !best.includes(i)) return []
      return [
        say('विकल्प ', 'पर्याय ') +
          (i + 1) +
          '. ' +
          quantity +
          ' × ' +
          dish.name +
          ' · ' +
          restaurant.name +
          ' · ' +
          price(dish.price * quantity) +
          ' · ' +
          time(dish.eta_minutes) +
          '.',
      ]
    })
    const lead =
      kind === 'unavailable'
        ? say(
            answer.missingFoods
              ? answer.searchCity +
                  ' में ' +
                  answer.missingFoods.join(' या ') +
                  ' नहीं मिला। ये दूसरे विकल्प हैं। '
              : 'सटीक मेल नहीं मिला। ये दूसरे विकल्प हैं। ',
            answer.missingFoods
              ? answer.searchCity +
                  ' मध्ये ' +
                  answer.missingFoods.join(' किंवा ') +
                  ' मिळाले नाही. हे इतर पर्याय आहेत. '
              : 'अचूक जुळणारा पदार्थ मिळाला नाही. हे इतर पर्याय आहेत. ',
          )
        : ''
    return lead + summary + (summary ? ' · ' : '') + list.join(' ') + ' ' + choose
  }
  if (kind === 'unavailable') {
    // Keep all rejection details visible when the service returns a specific reason.
    return say('यह अनुरोध पूरा नहीं हो सका। ', 'ही विनंती पूर्ण झाली नाही. ') + answer.text
  }
  if (kind === 'clarify') {
    if (answer.mealSummary)
      return answer.mealSummary + say('। इसे कार्ट में डालूँ?', '. हे कार्टमध्ये घालू का?')
    if (!message)
      return say(
        'मैं पूरी शर्त नहीं समझ पाया। कौन सा खाना चाहिए और क्या नहीं डालना है?',
        'मला सर्व अटी समजल्या नाहीत. कोणता पदार्थ हवा आणि काय टाळायचे?',
      )
    if (/what would you like to eat|which dish or cuisine/i.test(answer.text))
      return say('आप क्या खाना चाहेंगे?', 'तुम्हाला काय खायला आवडेल?')
    if (/empty/i.test(answer.text))
      return say('कार्ट खाली है। क्या जोड़ें?', 'कार्ट रिकामी आहे. काय घालू?')
    if (/preview first/i.test(answer.text))
      return say('पहले कार्ट देखें। क्या मँगवाना है?', 'आधी कार्ट तपासा. काय मागवायचे?')
    if (/cancel a placed order/.test(answer.text))
      return say('रद्द करने के लिए Orders खोलें।', 'रद्द करण्यासाठी Orders उघडा.')
  }
  return answer.text
}
