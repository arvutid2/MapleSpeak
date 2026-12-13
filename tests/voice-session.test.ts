import { afterEach, describe, expect, it, vi } from 'vitest';
import { VoiceSessionController, confirmedMapScope, stableMapScope } from '../apps/web/src/voiceSession';
import type { VoiceRoom, MapVoiceScope } from '@maple-voice/shared';
import type { VoiceSnapshot } from '@maple-voice/voice-engine';
const room=(id:string,kind:VoiceRoom['kind']='party'):VoiceRoom=>({id,name:id,kind,role:'member',member_count:2});
const scope=(name:string):MapVoiceScope=>({world:'Windia',channel:5,mapName:name,region:'Victoria Road'});
function fixture() {
  let state:VoiceSnapshot={status:'disconnected',people:[],micMuted:true,deafened:false};
  let listener=(s:VoiceSnapshot)=>{};
  const connections:string[]=[],requests:Array<{path:string;body:any}>=[];
  const engine={subscribe:(fn:typeof listener)=>{listener=fn;fn(state);return()=>{};},disconnect:vi.fn(async()=>{state={...state,status:'disconnected'};listener(state);}),connect:vi.fn(async(_url:string,token:string,options:any)=>{connections.push(token);state={...state,status:'connected',micMuted:!options.microphoneEnabled};listener(state);})};
  const request=async<T>(path:string,body:any):Promise<T>=>{requests.push({path,body});return (path==='/map-room'?{roomId:body.mapName,name:body.mapName}:{url:'local',token:body.roomId})as T;};
  return {engine,request,connections,requests,setState:(next:Partial<VoiceSnapshot>)=>{state={...state,...next};listener(state);}};
}
afterEach(()=>vi.useRealTimers());
describe('one primary voice session controller',()=>{
  it('never joins automatically before the explicit Map action and ignores map changes during groups/calls',async()=>{
    const f=fixture(),manager=new VoiceSessionController(f.engine,f.request,'tab');
    manager.updateMap(scope('Rocky Road I'));expect(f.requests).toHaveLength(0);
    for(const kind of ['party','guild','call']as const){await manager.join(room(kind,kind));const count=f.requests.length;manager.updateMap(scope('Rocky Road II'));expect(f.requests).toHaveLength(count);expect(manager.current.room?.kind).toBe(kind);}
    await manager.leave();manager.updateMap(scope('Rocky Road III'));expect(manager.current.room).toBeNull();expect(f.connections).toEqual(['party','guild','call']);
  });
  it('switches map A→B→A with fade, retains Map microphone intent and expires unavailable-map grace',async()=>{
    vi.useFakeTimers();const f=fixture(),manager=new VoiceSessionController(f.engine,f.request,'tab');
    await manager.joinMap(scope('A'));f.setState({micMuted:false,deafened:true});
    manager.updateMap(scope('B'));await vi.waitFor(()=>expect(manager.current.room?.id).toBe('B'));
    expect(f.engine.connect.mock.calls.at(-1)?.[2]).toMatchObject({fadeInMs:300,microphoneEnabled:true});
    manager.updateMap(scope('A'));await vi.waitFor(()=>expect(manager.current.room?.id).toBe('A'));
    manager.updateMap(null);await vi.advanceTimersByTimeAsync(2900);expect(manager.current.room?.id).toBe('A');
    await vi.advanceTimersByTimeAsync(200);expect(manager.current.waitingForMap).toBe(true);expect(manager.current.room).toBeNull();
    manager.updateMap(scope('A'));await vi.waitFor(()=>expect(manager.current.room?.id).toBe('A'));await manager.leave();
  });
  it('does not connect a stale token after rapid switching or after deliberate leave',async()=>{
    const f=fixture();let resolve:((v:any)=>void)|undefined;
    const request=async<T>(path:string,body:any):Promise<T>=>path==='/voice/join'&&body.roomId==='slow'?await new Promise<T>((done)=>{resolve=done;}):f.request(path,body);
    const manager=new VoiceSessionController(f.engine,request,'tab');const first=manager.join(room('slow'));
    await vi.waitFor(()=>expect(resolve).toBeDefined());const second=manager.join(room('new','guild'));resolve!({url:'local',token:'stale'});
    await Promise.all([first,second]);expect(f.connections).toEqual(['new']);
    const generations=f.requests.filter((r)=>r.body?.generation).map((r)=>r.body.generation);expect(generations).toEqual([...generations].sort((a,b)=>a-b));
    await manager.leave();expect(manager.current.room).toBeNull();
  });
  it('accepts only current map evidence with separate World/Channel',()=>{
    const base={mapName:'Rocky Road II',mapState:'current'as const,characterName:null,confidence:1,status:'confirmed'as const,observedAt:1,source:'ocr'as const};
    expect(confirmedMapScope(base,'Windia','5')?.mapName).toBe('Rocky Road II');
    expect(confirmedMapScope({...base,mapState:'pending'},'Windia','5')).toBeNull();
    expect(confirmedMapScope(base,'Windia','41')).toBeNull();expect(confirmedMapScope(base,'','5')).toBeNull();
  });
  it('keeps the existing map scope through a connected pending/stale OCR pause',()=>{
    const confirmed=scope('Rocky Road II');
    const base={...confirmed,mapState:'pending'as const,characterName:null,confidence:1,status:'uncertain'as const,observedAt:1,source:'ocr'as const,mapName:confirmed.mapName,nativeConnection:'connected'as const};
    expect(stableMapScope(base,'Windia','5',confirmed)).toEqual(confirmed);
    expect(stableMapScope({...base,mapState:'stale'},'Windia','5',confirmed)).toEqual(confirmed);
    expect(stableMapScope({...base,nativeConnection:'disconnected'},'Windia','5',confirmed)).toBeNull();
    expect(stableMapScope({...base,mapName:'Rocky Road III'},'Windia','5',confirmed)).toBeNull();
  });
  it('recovers the same call transport without sending an explicit end/leave',async()=>{
    vi.useFakeTimers();const f=fixture(),manager=new VoiceSessionController(f.engine,f.request,'tab');
    await manager.join(room('private','call'));const before=f.requests.length;
    f.setState({status:'disconnected'});await vi.advanceTimersByTimeAsync(1600);
    expect(manager.current.room?.id).toBe('private');
    expect(f.requests.slice(before).map((r)=>r.path)).toEqual(['/voice/join']);
    expect(f.engine.connect.mock.calls.at(-1)?.[2].microphoneEnabled).toBe(false);
    await manager.leave();
  });
});
