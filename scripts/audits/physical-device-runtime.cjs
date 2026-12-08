// Explicit device selection; never silently attaches to the first connected phone.
const devices = { tecno: 'TECNO BF6', vivo: 'V2034A' };
const port = 8083;
async function evaluate(device, expression) {
  if (!devices[device]) throw Error('Choose tecno or vivo explicitly');
  const pages = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) }).then(r => r.json());
  const matches = pages.filter(p => p.title === `com.zwanga (${devices[device]})` && p.description.includes('Bridgeless'));
  if (matches.length !== 1) throw Error('Exactly one matching device runtime required');
  const url = new URL(matches[0].webSocketDebuggerUrl);
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== String(port)) throw Error('Local Metro required');
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timeout = setTimeout(() => { socket.close(); reject(Error('Device evaluation timeout')); }, 20000);
    socket.addEventListener('open', () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true } })));
    socket.addEventListener('message', event => {
      const data = JSON.parse(event.data);
      if (data.id !== 1) return;
      clearTimeout(timeout); socket.close();
      if (data.error || data.result?.exceptionDetails) return reject(Error('Device evaluation failed'));
      resolve(data.result?.result?.value);
    });
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(Error('Device connection failed')); });
  });
}
const findModule = name => `[...globalThis.__r.getModules().values()].find(m=>m.verboseName===${JSON.stringify(name)})?.publicModule.exports`;
async function inspect(device) {
  return evaluate(device, `(()=>{
    const env=${findModule('config/env.ts')};
    const state=${findModule('store/index.ts')}?.store.getState();
    const user=state?.auth?.user;
    return {localApi:env?.envConfig?.apiUrl==='http://127.0.0.1:5200/api/v1',
      authenticated:!!state?.auth?.accessToken,role:user?.role,isDriver:user?.isDriver,
      kycStatus:user?.kycStatus,
      rides:Object.values(state||{}).filter(v=>v?.queries).flatMap(v=>Object.values(v.queries)
        .filter(q=>['getBookingById','getTripById'].includes(q.endpointName)).map(q=>({
          endpoint:q.endpointName,status:q.data?.status,pickedUp:q.data?.pickedUp,droppedOff:q.data?.droppedOff,
          pickedUpConfirmedByPassenger:q.data?.pickedUpConfirmedByPassenger,
          ownPassenger:q.data?.passengerId===user?.id,ownDriver:q.data?.driverId===user?.id}))),
      queries:Object.values(state||{}).filter(v=>v?.queries).flatMap(v=>Object.values(v.queries).map(q=>({
        endpoint:q.endpointName,status:q.status,error:q.error?.status}))) };
  })()`);
}
module.exports = { evaluate, findModule, inspect };
async function compareAccounts() {
  const snapshots = await Promise.all(['tecno', 'vivo'].map(device => evaluate(device, `(()=>{
    const state=${findModule('store/index.ts')}.store.getState();
    const queries=Object.values(state).filter(v=>v?.queries).flatMap(v=>Object.values(v.queries));
    return {userId:state.auth.user?.id,queries:queries.filter(q=>['getTripById','getBookingById'].includes(q.endpointName))
      .map(q=>({endpoint:q.endpointName,id:q.data?.id,driverId:q.data?.driverId,tripId:q.data?.tripId,status:q.data?.status,
      embeddedDriverId:q.data?.trip?.driverId}))};
  })()`)));
  return { distinctAccounts: snapshots[0].userId !== snapshots[1].userId,
    devices: snapshots.map((snapshot,index)=>({device:['tecno','vivo'][index], rides:snapshot.queries.map(q=>({
      endpoint:q.endpoint,status:q.status,otherPhoneIsDriver:(q.driverId||q.embeddedDriverId)===snapshots[1-index].userId,
      alsoOnOtherPhone:snapshots[1-index].queries.some(other=>other.id===q.id&&other.endpoint===q.endpoint)
    }))})) };
}
if (require.main === module) (process.argv[2] === 'compare' ? compareAccounts() : inspect(process.argv[2])).then(value=>console.log(JSON.stringify(value)))
  .catch(error=>{console.error(error.message);process.exitCode=1;});
