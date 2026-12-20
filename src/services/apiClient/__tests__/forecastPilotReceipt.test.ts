// Off-chain interoperability only. No real wallet or station.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyPilotTicket } from '../../forecastPilotReceipt';

const sample=JSON.parse(readFileSync(resolve('src/services/apiClient/__tests__/fixtures/airport-pilot.json'),'utf8'));
const {pins,packet}=sample;
const different='6f'.repeat(32);

function desktopExample(){
  const day=3;
  const bytes=new Uint8Array(15000);
  const view=new DataView(bytes.buffer);
  for(let i=0;i<500;i++){
    const t=-160+(i*7+day)%500;
    const raw=[t,t-75,9800+(day+i)%500,-135+(i*5+day)%240,78-(day*3+i)%205];
    const methods=[raw,raw.map((v,j)=>v+5+(i+j+day)%9),raw.map((v,j)=>v+2+(2*i+3*j+day)%8)];
    methods.forEach((row,m)=>row.forEach((x,k)=>view.setInt16(((i*3+m)*5+k)*2,x,true)));
  }
  return bytes;
}

describe('local Desktop airport evidence',()=>{
  it('matches the independent paper admission and disclosure without authorizing a payment',()=>{
    const report=verifyPilotTicket(packet,pins,desktopExample());
    expect(report).toEqual({
      product:'airport-five',airports:500,fields:5,selected:2,
      digest:sample.selected_sha256,wallet:pins.wallet,commitment:packet.commitment,
      lead:12,remainingSeconds:12*3600+packet.round.issue-packet.received,
      paymentProven:false,
    });
  });
  it.each([
    {nonce:'extra'}, {anchor:different}, {run:different},{commitment:different},
    {salt:different},{selected:1},{method:different},{forecaster:different},
    {received:packet.received-1},{opened:packet.opened+1},{frozen:packet.frozen+1},
    {opening:packet.receipt},{receipt:packet.signature},{signature:'00'.repeat(64)},
    {round:{...packet.round,chain:'111'}},{round:{...packet.round,issue:packet.round.issue+43200}},
    {round:{...packet.round,roster:different}},{round:{...packet.round,baseline:different}},
    {round:{...packet.round,inputs:different}},{round:{...packet.round,rules:different}},
  ])('rejects changed evidence',change=>{
    expect(()=>verifyPilotTicket({...packet,...change},pins,desktopExample())).toThrow();
  });
  it.each([
    {chain:'111'},{genesis:different},{recorder:different},{round:different},
    {anchor:different},{wallet:'0x'+'01'.repeat(20)},{selected:1},{method:different},
  ])('refuses a different set of trusted inputs',change=>{
    expect(()=>verifyPilotTicket(packet,{...pins,...change},desktopExample())).toThrow();
  });
  it('requires all source methods and exact signed little-endian point bytes',()=>{
    const data=desktopExample();
    expect(()=>verifyPilotTicket(packet,pins,data.subarray(0,5000))).toThrow();
    const backing=new Uint8Array(data.length+18);
    backing.set(data,3);
    expect(verifyPilotTicket(packet,pins,backing.subarray(3,3+data.length)).digest).toBe(sample.selected_sha256);
    for (const offset of [0,29,14999]){
      const changed=data.slice();
      changed[offset]^=1;
      expect(()=>verifyPilotTicket(packet,pins,changed)).toThrow();
    }
  });
});
