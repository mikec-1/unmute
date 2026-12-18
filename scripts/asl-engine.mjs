// setup-asl copies this module into the pinned GestureSign source before bundling.
import { ModelClient } from './src/ml/model-client';
import { TrackerClient } from './src/ml/tracker-client';
import { Recognizer } from './src/ml/recognizer';

export async function start(video, report, signal, vocab = []) {
  const {client, labels, meta} = await ModelClient.load();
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
      const { decision, partial } = event.result;
      if (partial || decision.kind !== 'sign') return report('retry');
      report('choose', decision.top.map(guess => labels[guess.index].label));
    });
    signal.addEventListener('abort', () => {recognizer.reset(); dispose();}, {once:true});
    report('ready');
    tracker.start(video, frame => recognizer.push(frame));
  } catch (error) {
    dispose();
    throw error;
  }
}
