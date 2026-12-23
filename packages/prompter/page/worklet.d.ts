/** The part of the scope of an audio worklet that worklet.js uses: the DOM types leave it out. */
declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void
