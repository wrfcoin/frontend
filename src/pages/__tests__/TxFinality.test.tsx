/** @jest-environment jsdom */
import React from 'react';
import { jest, afterEach, it, expect } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const first='1f'.repeat(32);
Object.assign(globalThis,{__VITE_ENV__:{VITE_WRFCOIN_NETWORK_ID:'mainnet',VITE_WRFCOIN_CHAIN_ID:'111',
  VITE_WRFCOIN_GENESIS_HASH:'0x'+first}});
const {default:Page}=await import('../ExploreTxPage');
const {parsePublicTransaction}=await import('../../services/publicTransaction');
const hash='0x'+'ab'.repeat(32);
const evidence={chainId:'111',networkId:'mainnet',genesisHash:first,txId:hash,blockHeight:20,
  blockHash:'ee'.repeat(32),stateRoot:'a1'.repeat(32),tipHeight:99,rawBftHeight:20};
const shown={hash,status:'included',blockHeight:20,txType:'Transfer',timestamp:'2026-12-18T14:00:00.000Z',windowLimited:true};
const message=(patch={})=>({success:true,data:{...shown,evidence:{...evidence,...patch}}});
const original=globalThis.fetch;
afterEach(()=>{cleanup();globalThis.fetch=original;});

it.each([{txId:'0x'+'cc'.repeat(32)},{blockHeight:19},{chainId:111},{networkId:'testnet'},
  {genesisHash:'d1'.repeat(32)},{stateRoot:'0'.repeat(64)},{blockHash:''},
  {rawBftHeight:100},{tipHeight:19},{rawBftHeight:'20'},{rawBftHeight:-1}])(
  'an unbound node reply is not a final transaction %j',change=>{
    expect(parsePublicTransaction(message(change),hash)).toBeNull();
});
it('does not import a status or a fallback height as raw finality',()=>{
  expect(parsePublicTransaction({...message(),success:false},hash)).toBeNull();
  expect(parsePublicTransaction({success:true,data:shown},hash)).toBeNull();
  expect(parsePublicTransaction(message({rawBftHeight:0,finalizedHeight:99}),hash))
    .toMatchObject({status:'included',evidence:{rawBftHeight:0}});
});

it('waits through a stalled vote, then exposes the matching public commitments only',async()=>{
  const replies=[message({rawBftHeight:19}),message({tipHeight:101,rawBftHeight:19}),
    message({tipHeight:102,sender:'redacted-owner',payload:'fixture-data'})];
  const lookup=jest.fn<typeof fetch>(async()=>Response.json(replies.shift()));
  globalThis.fetch=lookup;
  render(<MemoryRouter initialEntries={['/explore/tx/'+hash]}>
    <Routes><Route path="/explore/tx/:hash" element={<Page/>}/></Routes>
  </MemoryRouter>);
  await screen.findByText('Included');
  expect(document.body.textContent).toContain('Do not resend');
  fireEvent.click(screen.getByTestId('explore-tx-refresh'));
  await screen.findByText(/tip 101/i);
  expect(screen.getByTestId('explore-tx-status').textContent).toBe('Included');
  fireEvent.click(screen.getByTestId('explore-tx-refresh'));
  await screen.findByText('Block finalized');
  expect(screen.queryByTestId('explore-tx-refresh')).toBeNull();
  expect(document.body.textContent).toContain(evidence.blockHash);
  expect(document.body.textContent).toContain(evidence.stateRoot);
  expect(document.body.textContent).not.toMatch(/redacted-owner|fixture-data|Confirmed/);
  expect(lookup).toHaveBeenCalledTimes(3);
});
