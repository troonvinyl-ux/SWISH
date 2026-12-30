// Pure mocked regressions for the shared read governor; no live backend calls.
jest.mock('@/template',()=>({getSupabaseClient:jest.fn()}));
import {getSupabaseClient} from '@/template';
import {backendRead} from '../backendRequestService';
let client:any;
beforeEach(()=>{
  jest.useRealTimers();jest.clearAllMocks();
  client={auth:{getSession:jest.fn().mockResolvedValue({data:{session:{access_token:'session-a'}},error:null})}};
  (getSupabaseClient as jest.Mock).mockReturnValue(client);
});
afterEach(()=>jest.useRealTimers());
describe('Bounded collection hydration and authorization',()=>{
  test('bulk collection reads leave one slot for fresh account verification',async()=>{
    jest.useFakeTimers();
    let releaseFirst:(value:unknown)=>void=()=>{},releaseSecond:(value:unknown)=>void=()=>{};
    const first=jest.fn(()=>new Promise(resolve=>{releaseFirst=resolve;}));
    const second=jest.fn(()=>new Promise(resolve=>{releaseSecond=resolve;}));
    const a=backendRead('bulk-first',first,'background');
    const b=backendRead('bulk-second',second,'background');
    await jest.advanceTimersByTimeAsync(0);
    expect(first).toHaveBeenCalledTimes(1);expect(second).not.toHaveBeenCalled();
    const auth=jest.fn().mockResolvedValue({data:true,error:null});
    await expect(backendRead('fresh-account',auth,'access')).resolves.toEqual({data:true,error:null});
    expect(second).not.toHaveBeenCalled();
    releaseFirst({data:1,error:null});await a;await jest.advanceTimersByTimeAsync(0);
    expect(second).toHaveBeenCalledTimes(1);releaseSecond({data:2,error:null});await b;
  });
  test('queue waiting does not consume the dispatched read deadline',async()=>{
    jest.useFakeTimers();
    const first=backendRead('queue-blocker',()=>new Promise(resolve=>setTimeout(()=>resolve(1),80)),'background',100);
    const next=backendRead('queue-next',()=>new Promise(resolve=>setTimeout(()=>resolve(2),80)),'background',100);
    await jest.advanceTimersByTimeAsync(161);
    await expect(first).resolves.toBe(1);await expect(next).resolves.toBe(2);
  });
  test('queue expiry does not dispatch or trigger a backend cooldown',async()=>{
    jest.useFakeTimers();
    let release:(value:unknown)=>void=()=>{};
    const first=backendRead('queue-held',()=>new Promise(resolve=>{release=resolve;}),'background',1000);
    const op=jest.fn().mockResolvedValue('retry-success');
    const queued=backendRead('queue-expired',op,'background',100).catch(error=>error);
    await jest.advanceTimersByTimeAsync(101);
    expect((await queued).message).toMatch(/queue timed out before dispatch/);
    expect(op).not.toHaveBeenCalled();
    release(true);await first;
    await expect(backendRead('queue-expired',op,'background',100)).resolves.toBe('retry-success');
    expect(op).toHaveBeenCalledTimes(1);
  });
  test('queued verification cannot dispatch using a replacement login',async()=>{
    jest.useFakeTimers();
    let release:(value:unknown)=>void=()=>{};
    const held=backendRead('held-page',()=>new Promise(resolve=>{release=resolve;}),'background').catch(e=>e);
    const blocker=backendRead('held-account',()=>new Promise(resolve=>setTimeout(()=>resolve(true),100)),'access').catch(e=>e);
    await jest.advanceTimersByTimeAsync(0);
    const op=jest.fn().mockResolvedValue(true);
    const queued=backendRead('queued-account',op,'access').catch(e=>e);
    await jest.advanceTimersByTimeAsync(0);
    client.auth.getSession.mockResolvedValue({data:{session:{access_token:'session-b'}},error:null});
    release(true);await held;await jest.advanceTimersByTimeAsync(100);await blocker;
    expect((await queued).message).toMatch(/session changed before backend dispatch/);
    expect(op).not.toHaveBeenCalled();
  });
  test('a real stalled request still aborts and backs off, without replay',async()=>{
    jest.useFakeTimers();
    const op=jest.fn((signal:AbortSignal)=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true})));
    const read=backendRead('stalled-account',op,'access',100).catch(e=>e);
    await jest.advanceTimersByTimeAsync(101);
    expect((await read).message).toMatch(/request timed out/);
    await expect(backendRead('stalled-account',op,'access')).rejects.toThrow('timed out');
    expect(op).toHaveBeenCalledTimes(1);
    expect(op.mock.calls[0][0].aborted).toBe(true);
  });
});
