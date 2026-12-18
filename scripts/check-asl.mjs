// Local smoke test for a production build. Uses a synthetic video stream.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { strict as assert } from 'node:assert';
import next from 'next';
const web = new URL('../node_modules/.cache/asl-1491e0f974/web/',import.meta.url);
const {chromium} = createRequire(new URL('package.json', web))('playwright');
const fixture = JSON.parse(await readFile(new URL('public/replay/clips.json', web),'utf8'));
const app = next({dev:false, hostname:'127.0.0.1'});
await app.prepare();
const server = createServer(app.getRequestHandler());
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:'+server.address().port;
let browser;
try {
  browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage();
  page.setDefaultTimeout(25000);
  const posts=[];
  page.on('pageerror', e=>console.error(e.message));
  page.on('console', msg=>{if(msg.type()==='error') console.log(msg.text().slice(0,200))});
  await page.route('**/*',route=>{
    const req=route.request();
    if(req.method()==='POST') posts.push(req.url());
    if(!req.url().startsWith(origin+'/')||req.method()==='POST')return route.abort();
    return route.continue();
  });
  await page.addInitScript(() => {
    // The guided camera setup needs a person in view, so mark it as done for the synthetic video.
    localStorage.setItem('unmute.cameraSetup.done.v1', '1');
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas=document.createElement('canvas');
      canvas.width=640;canvas.height=480;
      const ctx=canvas.getContext('2d');
      setInterval(()=>ctx.fillRect(0,0,640,480),33);
      return canvas.captureStream(30);
    };
  });
  const btn = name=>page.getByRole('button',{name,exact:true});
  await page.goto(origin);
  await btn('ASL words').click();
  await btn('Camera').click();
  await page.getByText(/Sign one word/).waitFor();
  console.log('Both actual workers initialized on synthetic video');
  await btn('Stop').click();
  // Substitute only the tracker output, keeping the actual segmentation,
  // ONNX worker, confidence checks and Unmute UI.
  await page.route('**/tracker.worker-*.js',route=>route.fulfill({
    contentType:'text/javascript',
    body:`const {points,clips}=${JSON.stringify(fixture)};
    const clip=clips.find(c=>c.sign==='hello');
    let i=0;
    onmessage=({data})=>{
      if(data.type==='init')return postMessage({type:'ready',delegate:'CPU'});
      data.bitmap.close();
      const frame=new Float32Array(543*3).fill(NaN);
      const row=clip.frames[i];
      if(row)points.forEach((p,j)=>{
        if(row[j*2]!=null&&row[j*2+1]!=null)frame.set([row[j*2],row[j*2+1],0],3*p);
      });
      postMessage({type:'landmarks',frame,poses:1,t:1000*(++i)/clip.fps,ms:1});
    };`
  }));
  await btn('Camera').click();
  await btn('hello').waitFor();
  const draft=page.getByPlaceholder('Choose words above or type here');
  assert.equal(await draft.inputValue(),'');
  assert.equal(await page.locator('video + canvas').count(),1,'tracking overlay is shown while the camera runs');
  await btn('hello').click();
  assert.equal(await draft.inputValue(),'hello');
  await draft.fill('Hello, can we talk tomorrow?');
  assert.equal(await btn('Send to agent').isDisabled(),true);
  await btn('Stop').click();
  assert.equal(await draft.inputValue(),'Hello, can we talk tomorrow?');
  assert.equal(await page.locator('video + canvas').count(),0,'tracking overlay is removed with the camera');
  // Teach "Hi" from three replayed takes, then the same sign must come back as "Hi".
  await page.getByText('Teach signs').click();
  for (const label of ['Hi 0/3','Hi 1/3','Hi 2/3']) {
    await btn(label).click();
    await btn('Camera').click();
    await page.getByText(/Saved take/).waitFor();
    await btn('Stop').click();
  }
  await btn('Hi ✓').waitFor();
  await btn('Camera').click();
  await btn('Hi').click();
  assert.match(await draft.inputValue(),/ Hi$/);
  await btn('Stop').click();
  assert.deepEqual(posts,[]);
  console.log('PASS: three taught takes → "Hi" suggested and added to the draft.');
  console.log('PASS: replay → hello → review → edit. No automatic send. Disconnected send disabled.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  await app.close();
}
