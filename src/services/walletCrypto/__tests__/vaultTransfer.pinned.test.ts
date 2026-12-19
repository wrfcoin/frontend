/** @jest-environment jsdom */
import exchange from '../../../../contract-fixtures/native-transfer-review.json';
import { beforeEach, expect, it, jest } from '@jest/globals';

const genesis = '1e'.repeat(32);
const from = '0x' + '1'.repeat(40);
const to = '0x' + '2'.repeat(40);
const env = { VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_GENESIS_HASH: genesis };
(globalThis as any).__VITE_ENV__ = env;
const keyRead = jest.fn(() => ({ address: from }));
const unlock = jest.fn(async () => { throw new Error('no secret'); });
await jest.unstable_mockModule('../../walletVault', () => ({ readVault: keyRead, unlockVault: unlock }));
await jest.unstable_mockModule('../../../config/features', () => ({ FEATURES: { walletSend: true } }));
const { previewVaultTransfer, submitVaultTransfer, QUOTE_CHANGED_MESSAGE } = await import('../vaultTransfer');
const fee = { active:true, scheduled:true, base_units:'5000', burned:true, sponsorable:true,
  feature:'transfer_fee_burn', next_height:71 };
const chain = { chainId:'111', networkId:'mainnet', genesisHash:genesis };
const nonce = { address:from, nonce:'9', spendable_base_units:'1234567890', transfer_fee:fee, chain };
const fetcher = jest.fn(async (url: unknown) => new Response(
  JSON.stringify(String(url).endsWith('/nonce') ? nonce : { address:from,balance:'1234567890',chain }), {status:200}));
beforeEach(() => {
  (globalThis as any).fetch=fetcher;
  env.VITE_WRFCOIN_GENESIS_HASH=genesis;
  jest.clearAllMocks();
});
it.each([true,false])('can review either explicitly verified joint choice %s',async(active)=>{
  const selected={...fee,active,scheduled:active,sponsorable:active,base_units:active?'5000':'0'};
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({...nonce,transfer_fee:selected})));
  expect(await previewVaultTransfer(from,to,'1')).toMatchObject({
    chainId:'111',networkId:'mainnet',nonce:'9',feeBaseUnits:selected.base_units,
    reviewedBalanceBaseUnits:'1234567890',
  });
});
it.each([
  { address: to }, { nonce: 9 }, {nonce:'09'}, {chain:null}, {chain:{...chain,chainId:111}},
  { chain:{...chain, networkId:'testnet'}}, { chain:{...chain,genesisHash:'2'.repeat(64)}},
  { transfer_fee:null }, {transfer_fee:{...fee,active:false}},
  { transfer_fee:{...fee,burned:false}}, {transfer_fee:{...fee,scheduled:false}},
  { transfer_fee:{...fee,sponsorable:false}}, {transfer_fee:{...fee,base_units:'7000'}},
  { transfer_fee:{...fee,next_height:1}}, {transfer_fee:{...fee,feature:'other'}},
])('refuses contradictory Mainnet evidence at preview %j',async change=>{
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({...nonce,...change})));
  await expect(previewVaultTransfer(from,to,'1')).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(keyRead).not.toHaveBeenCalled();
});
it('fails before reading the vault when the chain changed during review',async()=>{
  const preview=await previewVaultTransfer(from,to,'1');
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({...nonce,chain:{...chain,chainId:'888'}})));
  await expect(submitVaultTransfer(preview,'fixture')).rejects.toThrow(QUOTE_CHANGED_MESSAGE);
  expect(keyRead).not.toHaveBeenCalled();
  expect(unlock).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.some(([url])=>String(url).endsWith('/send'))).toBe(false);
});
it.each(['', '0'.repeat(64),'1e'.repeat(31)])('refuses a missing or invalid build pin %s',async pin=>{
  env.VITE_WRFCOIN_GENESIS_HASH=pin;
  await expect(previewVaultTransfer(from,to,'1')).rejects.toThrow();
  expect(keyRead).not.toHaveBeenCalled();
});
it('invalidates a reviewed quote before unlock if the active pair has changed',async()=>{
  const preview=await previewVaultTransfer(from,to,'1');
  const changed={...fee,active:false,scheduled:false,sponsorable:false,base_units:'0'};
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({...nonce,transfer_fee:changed})));
  await expect(submitVaultTransfer(preview,'fixture')).rejects.toThrow(QUOTE_CHANGED_MESSAGE);
  expect(unlock).not.toHaveBeenCalled();
});

it.each([
  {spendable_base_units:'0'}, {spendable_base_units:null}, {spendable_base_units:1234567890},
  {spendable_base_units:'01234567890'}, {spendable_base_units:'9999999999999999'},
])('refuses missing, inconsistent or inexact quoted balance %j',async change=>{
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({...nonce,...change})));
  await expect(previewVaultTransfer(from,to,'1')).rejects.toThrow();
});
it.each([{chain:null}, {chain:{...chain,genesisHash:'a'.repeat(64)}},{address:to}])(
  'matches the balance to the same release and account %j',async change=>{
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify(nonce)));
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({address:from,chain,balance:'1234567890',...change})));
    await expect(previewVaultTransfer(from,to,'1')).rejects.toThrow();
});


it.each(exchange)('consumes the compiled relay response for a locked account %j',async record=>{
  const address=record.nonceView.address;
  const mixed='0x'+address.slice(2).replaceAll('a','A');
  fetcher.mockResolvedValueOnce(Response.json(record.nonceView));
  fetcher.mockResolvedValueOnce(Response.json(record.accountView));
  const p=await previewVaultTransfer(mixed,to,'1');
  expect(p).toMatchObject({from:address,nonce:'5',feeBaseUnits:record.nonceView.transfer_fee.base_units,
    reviewedBalanceBaseUnits:'800000000',reviewedNextHeight:7101});
  expect(p.reviewedBalanceBaseUnits).not.toBe(record.accountView.earned_balance_total);
  const fee={...record.nonceView.transfer_fee,sponsorable:undefined};
  fetcher.mockResolvedValueOnce(Response.json({...record.nonceView,transfer_fee:fee}));
  await expect(previewVaultTransfer(mixed,to,'1')).rejects.toThrow(QUOTE_CHANGED_MESSAGE);
});
