// setup-asl copies this module into the pinned GestureSign source before bundling.
import { ModelClient } from './src/ml/model-client';
import { TrackerClient } from './src/ml/tracker-client';
import { Recognizer } from './src/ml/recognizer';
import { matchGesture } from './src/ml/prototypes';

let teach; // upstream thresholds for taught signs, set once the model has loaded

/** Nearest taught sign for an embedding. gestures: [{id, name, takes: number[][]}], used once they have 3 takes. */
export function match(embedding, gestures) {
  const m = matchGesture(embedding, gestures, teach);
  return m.kind === 'empty' ? null
    : {name: m.gesture.name, similarity: m.similarity, sure: m.kind === 'match'};
}

export async function start(video, report, signal, vocab = []) {
  const {client, labels, meta} = await ModelClient.load();
  teach = meta.teach;
  if (vocab.length) {
    const missing = vocab.filter(sign => !labels.some(l => l.sign === sign));
    if (missing.length) throw new Error('Unknown ASL signs: ' + missing.join(', '));
    // The softmax runs over shipped signs only, so this narrows the choice without retraining.
    for (const l of labels) l.shipped = vocab.includes(l.sign);
    // shortcut: 0.5 is a guess (upstream 0.29 was calibrated for 250 signs), measure on webcam clips before growing the list
    meta.calibration = {...meta.calibration, notSureBelow: 0.5};
  }
  let tracker;
  const dispose = () => { tracker?.dispose(); client.dispose(); };
  if (signal.aborted) return dispose();
  try {
    tracker = await TrackerClient.create(meta.featureSet);
    if (signal.aborted) return dispose();
    const recognizer = new Recognizer(meta, labels, input => client.infer(input), event => {
      if (signal.aborted) return;
      if (event.type === 'error') return report('error');
      if (event.type === 'signing') return report('signing');
      if (event.type === 'discarded') return report('retry');
      if (event.type !== 'result') return;
      const { decision, partial, inference } = event.result;
      if (partial) return report('retry');
      // The embedding goes out even when the model is unsure: taught signs match on it.
      const words = decision.kind === 'sign' ? decision.top.map(guess => labels[guess.index].label) : [];
      report(words.length ? 'choose' : 'retry', words, inference.embedding);
    });
    signal.addEventListener('abort', () => {recognizer.reset(); dispose();}, {once:true});
    report('ready');
    tracker.start(video, frame => recognizer.push(frame));
  } catch (error) {
    dispose();
    throw error;
  }
}
