import { test, expect, type Browser, type Page, type Route } from '@playwright/test';
import { accounts } from '../support/database.js';
import { execFileSync } from 'node:child_process';

type Name=keyof typeof accounts;
function token(name:Name){return [Buffer.from('{}').toString('base64url'),Buffer.from(JSON.stringify({sub:accounts[name],exp:Math.floor(Date.now()/1000)+3600,role:'authenticated',aud:'authenticated'})).toString('base64url'),'fixture-signature'].join('.');}
async function player(browser:Browser,name:Name){
  const context=await browser.newContext({permissions:['microphone']});
  await context.routeWebSocket(/127\.0\.0\.1:8770/,(route)=>{
    if(name!=='alice'||!process.env.OVERLAY_TEST_BRIDGE_PORT){route.close();return;}
    const relay=new WebSocket('ws://127.0.0.1:'+process.env.OVERLAY_TEST_BRIDGE_PORT+'/v1/overlay');
    const pending:string[]=[];
    route.onMessage((data)=>{if(relay.readyState===WebSocket.OPEN)relay.send(String(data));else pending.push(String(data));});
    relay.addEventListener('open',()=>{for(const data of pending)relay.send(data);});
    relay.addEventListener('message',(event)=>route.send(String(event.data)));
    route.onClose(()=>relay.close());
  });
  await context.addInitScript(({id,access_token})=>{
    localStorage.setItem('sb-127-auth-token',JSON.stringify({access_token,refresh_token:'fixture-refresh',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user:{id,aud:'authenticated',role:'authenticated',app_metadata:{provider:'google'},user_metadata:{full_name:'PRIVATE NAME'},created_at:new Date().toISOString()}}));
    localStorage.setItem('maple-map-world','Windia');localStorage.setItem('maple-map-channel','5');
  },{id:accounts[name],access_token:token(name)});
  const page=await context.newPage();
  const api=async(path:string,body?:unknown)=>{
    const response=await page.request.fetch('http://127.0.0.1:3002/api'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token(name)},...(body===undefined?{}:{data:body})});
    expect(response.ok(),await response.text()).toBe(true);return response.json();
  };return {page,context,api};
}
async function manualMap(page:Page,map:string){
  const settings=page.locator('.detection-settings');
  if((await settings.getAttribute('open'))===null)await settings.locator('summary').first().click();
  const input=page.getByLabel('Map name',{exact:true});
  if(!(await input.count()))await page.getByRole('button',{name:'Enter a map manually',exact:true}).click();
  await input.fill(map);await page.getByRole('button',{name:'Confirm',exact:true}).click();
  await expect(page.locator('.detected-location h3')).toHaveText(map);
}
const connected=(page:Page)=>page.getByText('Connected',{exact:true});
test('real LiveKit: explicit Map → Party → Guild → accepted Friends call; navigation and map changes never steal voice',async({browser})=>{
  test.skip(process.env.TEST_LIVEKIT!=='1','Requires local LiveKit server.');test.setTimeout(90000);
  const a=await player(browser,'alice'),b=await player(browser,'bob');
  try{
    await a.api('/commands',{type:'friend.request',target:accounts.bob});
    const request=(await b.api('/state')).requests[0];await b.api('/commands',{type:'friend.respond',requestId:request.id,accept:true});
    const party=(await a.api('/commands',{type:'room.create',kind:'party',name:'MVP Party'})).roomId;
    const partyCode=(await a.api('/commands',{type:'room.invite',roomId:party})).code;await b.api('/commands',{type:'room.join',code:partyCode});
    const guild=(await a.api('/commands',{type:'room.create',kind:'guild',name:'MVP Guild'})).roomId;
    const guildCode=(await a.api('/commands',{type:'room.invite',roomId:guild})).code;await b.api('/commands',{type:'room.join',code:guildCode});
    for(const c of [a,b]){await c.page.goto('/');await manualMap(c.page,'Rocky Road II');await expect(connected(c.page)).toHaveCount(0);await c.page.getByRole('button',{name:'Join voice',exact:true}).click();await expect(connected(c.page)).toBeVisible();}
    await expect(a.page.locator('.voice-people .person-row')).toHaveCount(2);
    await a.page.getByRole('button',{name:'Unmute mic',exact:true}).click();
    await expect.poll(()=>b.page.locator('audio[data-voice-audio]').count()).toBe(1);
    for (const map of ['Rocky Road III','Rocky Road II']) {
      await manualMap(a.page,map);
      await expect(a.page.getByRole('status').filter({hasText:`Active: Map Voice · Windia · ${map} · CH 5`})).toHaveCount(1);
      await expect(connected(a.page)).toBeVisible();
    }
    // Let several server reconciliation passes run after returning to A.
    await expect(a.page.locator('.voice-people .person-row')).toHaveCount(2);
    await expect.poll(()=>b.page.locator('audio[data-voice-audio]').count()).toBe(1);
    await a.page.waitForTimeout(2200);await expect(connected(a.page)).toBeVisible();
    let heartbeatDone!:(route:Route)=>void;
    const oldHeartbeat=new Promise<Route>((resolve)=>{heartbeatDone=resolve;});let delayed=false;
    await a.page.route('**/api/voice/heartbeat',(route)=>{if(!delayed){delayed=true;heartbeatDone(route);}else void route.continue();});
    const staleHeartbeat=await oldHeartbeat;
    const mapJoinCount=await a.page.evaluate(()=>performance.getEntriesByType('resource').filter((x)=>x.name.endsWith('/api/voice/join')).length);
    await a.page.getByRole('button',{name:'Party',exact:true}).click();await expect(connected(a.page)).toBeVisible();
    await expect(a.page.getByRole('status').filter({hasText:'Active: Map Voice'})).toHaveCount(1);
    expect(await a.page.evaluate(()=>performance.getEntriesByType('resource').filter((x)=>x.name.endsWith('/api/voice/join')).length)).toBe(mapJoinCount);
    for(const c of [a,b]){
      await c.page.getByRole('button',{name:'Party',exact:true}).click();await c.page.getByRole('button',{name:/MVP Party/}).click();await c.page.getByRole('button',{name:'Join party voice',exact:true}).click();await expect(c.page.getByRole('status').filter({hasText:'Active: Party Voice'})).toHaveCount(1);
    }
    await staleHeartbeat.fulfill({status:403,json:{error:'Previous Map lease expired.'}});
    await expect.poll(async()=> (await a.api('/rooms/'+party)).room.party_activated_at).not.toBeNull();
    await a.page.getByRole('button',{name:'Map Voice',exact:true}).click();await manualMap(a.page,'Rocky Road III');
    await expect(a.page.getByRole('status').filter({hasText:'Active: Party Voice'})).toHaveCount(1);await expect(connected(a.page)).toBeVisible();
    if(process.env.OVERLAY_TEST_BRIDGE_PORT)execFileSync('powershell.exe',['-NoProfile','-File','scripts/overlay-visual-check.ps1','-Action','capture-window','-Output','artifacts/voice-mvp-overlay-party-browsing-map.png'],{windowsHide:true});
    await a.page.getByRole('button',{name:'Party',exact:true}).click();await a.page.getByRole('button',{name:/MVP Party/}).click();await a.page.getByText('Room options',{exact:true}).click();
    a.page.once('dialog',(dialog)=>dialog.accept());await a.page.getByRole('button',{name:'Leave party',exact:true}).click();
    await expect.poll(async()=> (await b.api('/rooms/'+party)).room.role).toBe('owner');
    expect((await b.api('/rooms/'+party)).room.party_expires_at).toBeTruthy();await expect(connected(b.page)).toBeVisible();
    for(const c of [a,b]){
      await c.page.getByRole('button',{name:'Guild',exact:true}).click();await c.page.getByRole('button',{name:/MVP Guild/}).click();
      const switchButton=c.page.getByRole('button',{name:'Join guild voice',exact:true});
      if(await switchButton.count())await switchButton.click();else await c.page.getByRole('button',{name:'Join voice',exact:true}).click();
      await expect(c.page.getByRole('status').filter({hasText:'Active: Guild Voice'})).toHaveCount(1);
    }
    await a.page.getByRole('button',{name:'Friends',exact:true}).click();await expect(connected(a.page)).toBeVisible();
    await a.page.getByRole('button',{name:'Call',exact:true}).click();await expect(a.page.getByText('Calling…',{exact:true})).toBeVisible();
    await expect(connected(a.page)).toHaveCount(0);await expect(b.page.getByRole('status').filter({hasText:'Active: Guild Voice'})).toHaveCount(1);
    await b.page.getByRole('button',{name:'Accept & switch',exact:true}).click();
    for(const c of [a,b])await expect(c.page.getByRole('status').filter({hasText:'Active: Friends call'})).toHaveCount(1);
    await a.page.getByRole('button',{name:'Unmute mic',exact:true}).click();await expect.poll(()=>b.page.locator('audio[data-voice-audio]').count()).toBe(1);
    const rms=await b.page.evaluate(async()=>{
      const element=document.querySelector<HTMLAudioElement>('audio[data-voice-audio]')!;const audio=new AudioContext();await audio.resume();const source=audio.createMediaStreamSource(element.srcObject as MediaStream);const analyser=audio.createAnalyser();source.connect(analyser);const samples=new Float32Array(analyser.fftSize);let peak=0;
      for(let i=0;i<30;i++){analyser.getFloatTimeDomainData(samples);peak=Math.max(peak,...samples.map(Math.abs));if(peak>.001)break;await new Promise((resolve)=>setTimeout(resolve,50));}source.disconnect();await audio.close();return peak;
    });expect(rms).toBeGreaterThan(.001);
    await a.page.reload();
    await expect(a.page.getByRole('button',{name:'Join accepted call',exact:true})).toBeVisible();
    await a.page.getByRole('button',{name:'Join accepted call',exact:true}).click();
    await expect(a.page.getByRole('status').filter({hasText:'Active: Friends call'})).toHaveCount(1);
    await expect(b.page.getByRole('status').filter({hasText:'Active: Friends call'})).toHaveCount(1);
    await expect(a.page.getByRole('button',{name:'Unmute mic',exact:true})).toBeEnabled();
    if(process.env.OVERLAY_TEST_BRIDGE_PORT)execFileSync('powershell.exe',['-NoProfile','-File','scripts/overlay-visual-check.ps1','-Action','leave-voice'],{windowsHide:true});
    else await a.page.getByRole('button',{name:'Leave voice',exact:true}).click();
    for(const c of [a,b]){await expect(connected(c.page)).toHaveCount(0,{timeout:10000});await expect(c.page.locator('audio[data-voice-audio]')).toHaveCount(0);}
    expect((await a.api('/rooms/'+guild)).room.kind).toBe('guild');
    await a.page.screenshot({path:'artifacts/voice-modes-call-ended.png',fullPage:true});
  }finally{await a.context.close();await b.context.close();}
});

test('real Party timer: a never-active creation survives while an active singleton expires after 60 seconds',async({browser})=>{
  test.skip(process.env.TEST_LIVEKIT!=='1','Requires local LiveKit server.');test.setTimeout(95000);
  const c=await player(browser,'cara'),d=await player(browser,'drew');
  try{
    const waiting=(await c.api('/commands',{type:'room.create',kind:'party',name:'Still inviting'})).roomId;
    const active=(await c.api('/commands',{type:'room.create',kind:'party',name:'Timed Party'})).roomId;
    const code=(await c.api('/commands',{type:'room.invite',roomId:active})).code;
    await d.api('/commands',{type:'room.join',code});
    for(const user of [c,d]){
      await user.page.goto('/');await user.page.getByRole('button',{name:'Party',exact:true}).click();
      await user.page.getByRole('button',{name:/Timed Party/}).click();
      await user.page.getByRole('button',{name:'Join voice',exact:true}).click();await expect(connected(user.page)).toBeVisible();
    }
    await expect.poll(async()=>(await c.api('/rooms/'+active)).room.party_activated_at).not.toBeNull();
    await d.page.getByRole('button',{name:'Leave voice',exact:true}).click();
    await expect.poll(async()=>(await c.api('/rooms/'+active)).room.party_expires_at).not.toBeNull();
    const deadline=Date.parse((await c.api('/rooms/'+active)).room.party_expires_at);
    expect(deadline-Date.now()).toBeGreaterThan(55000);
    // This waits for the real server deadline; no accelerated clock or DB edits.
    await expect.poll(async()=> (await c.api('/state')).rooms.some((room:any)=>room.id===active),{timeout:72000,intervals:[1000,2000]}).toBe(false);
    await expect(connected(c.page)).toHaveCount(0,{timeout:10000});
    const remaining=(await c.api('/rooms/'+waiting)).room;
    expect(remaining.party_activated_at).toBeNull();expect(remaining.kind).toBe('party');
    console.log(`Measured active-singleton expiry: ${(Date.now()-(deadline-60000))/1000} seconds; never-active creation remains available.`);
  }finally{await c.context.close();await d.context.close();}
});
