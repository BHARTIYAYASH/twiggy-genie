import { SarvamAIClient } from 'sarvamai'

const apiSubscriptionKey = process.env.SARVAM_API_KEY?.trim()
if (!apiSubscriptionKey) {
  console.error('Set SARVAM_API_KEY in .env or the server environment.')
  process.exitCode = 1
} else {
  try {
    const client = new SarvamAIClient({ apiSubscriptionKey, maxRetries: 0, timeoutInSeconds: 12 })
    const { translated_text } = await client.text.translate({
      input: 'मला दोन डोसे हवे आहेत.',
      source_language_code: 'mr-IN',
      target_language_code: 'en-IN',
      model: 'sarvam-translate:v1',
      mode: 'formal',
    })
    if (!translated_text?.trim() || translated_text.includes(apiSubscriptionKey)) throw Error()
    console.log(translated_text.trim())
  } catch (error) {
    console.error(
      'Sarvam translation failed.',
      error.statusCode || 'Check your connection and key.',
    )
    process.exitCode = 1
  }
}
