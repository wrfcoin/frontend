/**
 * Private, read-only airport pilot verifier. No wallet, key store, RPC or
 * signing capability. A receipt proves only the two paper recorder events.
 * Independent sources must supply the pins and confirm the underlying inputs.
 * Production forecast submission does not call this module.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { sha3_256 } from '@noble/hashes/sha3.js';
import { bytesToHex } from './walletCrypto/firstPartyKeys';

const utf8 = new TextEncoder();
const fields = ['t2m', 'td2m', 'msl', 'u10', 'v10'];
const limits = [[-800,600],[-800,600],[8500,10900],[-900,900],[-900,900]];

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error('Airport pilot receipt does not match the independent evidence.');
}
function shape(input: unknown, names: string): asserts input is Record<string, unknown> {
  requireValid(typeof input === 'object' && input !== null && !Array.isArray(input)
    && Object.keys(input).sort().join(',') === names);
}
function integer(input: unknown): number {
  requireValid(typeof input === 'number' && Number.isSafeInteger(input) && input >= 0);
  return input;
}
function hex(input: unknown, size = 32): string {
  requireValid(typeof input === 'string' && input.length === size * 2
    && /^[0-9a-f]+$/.test(input) && !/^0+$/.test(input));
  return input;
}
function bytes(input: unknown, size = 32): Uint8Array {
  const h = hex(input,size);
  return Uint8Array.from({length:size},(_,i)=>parseInt(h.slice(2*i,2*i+2),16));
}
function digest(data: Uint8Array) {
  return bytesToHex(sha256(data));
}
function recordHash(domain: string, data: Record<string, string | number | string[]>) {
  const pairs = Object.keys(data).sort().map(k=>[k, data[k]]);
  return digest(utf8.encode(domain + '\u0000' + JSON.stringify(Object.fromEntries(pairs))));
}
function verify(publicKey: string, signature: unknown, tag: string, round: string,
  fields: Array<string|number>) {
  const payload = utf8.encode(JSON.stringify(['WRFCOIN-OFFLINE-PILOT-1',tag,round,fields]));
  requireValid(ed25519.verify(bytes(signature,64),payload,bytes(publicKey),{zip215:false}));
}

function selectedDigest(points: Uint8Array, selected: number) {
  requireValid(points instanceof Uint8Array && points.byteLength === 15000 && selected < 3);
  const packed = new Uint8Array(5000);
  const view = new DataView(points.buffer, points.byteOffset, points.byteLength);
  for (let i=0; i<500; i++) {
    const offset = (3*i+selected)*10;
    const row=limits.map(([low,high],j)=>{
      const v = view.getInt16(offset+j*2,true);
      requireValid(v>=low && v<=high);
      return v;
    });
    requireValid(row[1]<=row[0] && row[3]**2+row[4]**2<=900**2);
    packed.set(points.subarray(offset,offset+10),10*i);
  }
  return digest(packed);
}

export function verifyPilotTicket(packet: unknown, pins: unknown, points: Uint8Array) {
  shape(pins, 'anchor,chain,genesis,method,recorder,round,selected,wallet');
  shape(packet, 'anchor,commitment,forecaster,frozen,method,opened,opening,receipt,received,round,run,salt,selected,signature');
  const q = packet.round;
  shape(q, 'availability,baseline,chain,genesis,inputs,issue,lead,roster,rules');
  const chain = q.chain;
  const issue = integer(q.issue);
  const availability = integer(q.availability);
  const lead = integer(q.lead);
  const frozen = integer(packet.frozen);
  const received = integer(packet.received);
  const opened = integer(packet.opened);
  const target=issue+lead*3600;
  const cutoff=issue+6*3600;
  requireValid((chain==='111'||chain==='888') && chain===pins.chain && q.genesis===pins.genesis
    && issue % 43200 === 0 && [12,24,48].includes(lead) && Number.isSafeInteger(target)
    && issue<=availability && availability<=frozen && frozen<=received
    && received<cutoff && cutoff<=opened && opened<target);
  const round=recordHash('airport-five-round-v1',{
    availability, baseline:hex(q.baseline), chain, count:500, fields, genesis:hex(q.genesis),
    inputs:hex(q.inputs), issue, lead, roster:hex(q.roster), rules:hex(q.rules),
  });
  requireValid(round===pins.round);
  const forecaster=hex(packet.forecaster);
  const payout=bytesToHex(sha3_256(bytes(forecaster))).slice(0,40);
  const wallet='0x'+payout;
  const recorder=hex(pins.recorder);
  const method=hex(packet.method);
  const selected=integer(packet.selected);
  const anchor=hex(packet.anchor);
  requireValid(recorder!==forecaster && wallet===pins.wallet && method===pins.method
    && selected===pins.selected && anchor===pins.anchor);
  const forecast=selectedDigest(points,selected);
  const run=digest(points);
  requireValid(run===packet.run);
  const commitment=recordHash('airport-five-entry-v1',{
    forecast,forecaster,frozen,method,payout,round,run,salt:hex(packet.salt),selected,
  });
  requireValid(commitment===packet.commitment);
  verify(forecaster,packet.signature,'bid',round,[forecaster,payout,commitment]);
  verify(recorder,packet.receipt,'accepted',round,[forecaster,commitment,received,anchor]);
  verify(recorder,packet.opening,'reveal',round,[forecaster,commitment,opened]);
  return {product:'airport-five',airports:500,fields:5,selected,digest:forecast,wallet,
    commitment,lead,remainingSeconds:target-received,paymentProven:false} as const;
}
