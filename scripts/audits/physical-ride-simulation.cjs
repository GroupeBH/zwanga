// Local, explicit two-phone test only. Never log identities, tokens or coordinates.
const { evaluate, findModule } = require('./physical-device-runtime.cjs');
const moduleStore = findModule('store/index.ts');
const moduleEnv = findModule('config/env.ts');
async function context() {
  const passenger = await evaluate('vivo', `(()=>{
    if (${moduleEnv}.envConfig.apiUrl!=='http://127.0.0.1:5200/api/v1') throw Error('Local API required');
    const state=${moduleStore}.store.getState();
    const bookings=Object.values(state).filter(v=>v?.queries).flatMap(v=>Object.values(v.queries))
      .filter(q=>q.endpointName==='getBookingById'&&q.data?.passengerId===state.auth.user.id&&q.data.status==='accepted');
    if(bookings.length!==1) throw Error('Exactly one passenger booking required');
    return {userId:state.auth.user.id,bookingId:bookings[0].data.id,tripId:bookings[0].data.tripId};
  })()`);
  const trip = await read('tecno', `/trips/${encodeURIComponent(passenger.tripId)}`);
  const booking = await read('vivo', `/bookings/${encodeURIComponent(passenger.bookingId)}`);
  const ownsTrip = await evaluate('tecno', `${moduleStore}.store.getState().auth.user.id===${JSON.stringify(trip.driverId)}`);
  if (!ownsTrip || booking.tripId !== trip.id || booking.passengerId !== passenger.userId) throw Error('Two-phone ride ownership mismatch');
  return {trip, booking, passenger};
}
async function read(device, path) {
  return evaluate(device, `(async()=>{
    if (${moduleEnv}.envConfig.apiUrl!=='http://127.0.0.1:5200/api/v1') throw Error('Local API required');
    const state=${moduleStore}.store.getState();
    const response=await fetch(${JSON.stringify('http://127.0.0.1:5200/api/v1'+path)},
      {headers:{Authorization:'Bearer '+state.auth.accessToken}});
    if(!response.ok) throw Error('Local read failed');
    return response.json();
  })()`);
}
async function main() {
  const {trip,booking}=await context();
  console.log(JSON.stringify({matched:true,tripStatus:trip.status,bookingStatus:booking.status,
    pickedUp:booking.pickedUp,droppedOff:booking.droppedOff,
    passengerPickup:booking.pickedUpConfirmedByPassenger,
    tripFields:Object.keys(trip),bookingFields:Object.keys(booking)}));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
