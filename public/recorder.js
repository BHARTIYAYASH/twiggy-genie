// Forward short blocks rather than running recognition on the audio rendering thread.
class Recorder extends AudioWorkletProcessor {
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (samples?.length) this.port.postMessage(samples)
    return true
  }
}
registerProcessor('genie-input', Recorder)
