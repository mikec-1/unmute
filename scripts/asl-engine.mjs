// setup-asl copies this module into the pinned GestureSign source before bundling.
import { ModelClient } from './src/ml/model-client';
import { TrackerClient } from './src/ml/tracker-client';
import { Recognizer } from './src/ml/recognizer';
import { matchGesture } from './src/ml/prototypes';
import { drawLandmarks } from './src/lib/overlay';

/** A canvas laid over the video that shows what the tracker sees. Returns {draw, remove}. */
function overlay(video) {
  const canvas = document.createElement('canvas');
  // Same classes as the video, so the mirror and the crop match it exactly.
  canvas.className = video.className;
  canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:1';
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  video.after(canvas);
  const ctx = canvas.getContext('2d');
  return {
    draw(frame) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Faint dots: all 543 tracked points. Most of the face is tracked but not used by the model.
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      for (let i = 0; i < frame.length; i += 3) {
        if (Number.isFinite(frame[i])) ctx.fillRect(frame[i] * canvas.width - 1, frame[i + 1] * canvas.height - 1, 2, 2);
      }
      // Bright lines and dots: the hands, upper body and lips the model reads.
      drawLandmarks(ctx, frame, undefined, {clear: false});
    },
    remove: () => canvas.remove(),
  };
}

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
  const points = overlay(video);
  const dispose = () => { points.remove(); tracker?.dispose(); client.dispose(); };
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
    tracker.start(video, frame => { points.draw(frame.frame); recognizer.push(frame); });
  } catch (error) {
    dispose();
    throw error;
  }
}
