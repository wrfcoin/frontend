/** @jest-environment jsdom */
import React from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';

const stub = () => ({ default: () => null });
for (const path of ['ComputationalNFT/NFTShowcase', 'ComputationalNFT/WRFGFSRecipeBuilder', 'ComputationalNFT/EnterpriseDemo', 'nft/BrowseNFTTab', 'nft/MyExecutionsTab']) {
  await jest.unstable_mockModule(`../../${path}`, stub);
}
const { default: UnifiedNFTDashboard } = await import('../UnifiedNFTDashboard');

it('the Create NFT tab says it is not available yet and has no form', () => {
  const { container } = render(<UnifiedNFTDashboard />);
  fireEvent.click(screen.getByText('Create NFT'));
  expect(screen.getByTestId('nft-create-unavailable').textContent).toBe('Creating NFTs is not available yet.');
  expect(container.querySelector('form, input, textarea, button')).toBeNull();
});

it('no page loads a form that creates an NFT', () => {
  const files = readdirSync('src', { recursive: true }).map(f => join('src', f)).filter(f => /\.(jsx?|tsx?)$/.test(f) && !/__tests__|stories/.test(f));
  const loading = files.filter(f => /(?:from\s*|import\()\s*['"][^'"]*(?:CreateNft\/CreateNft|CreateNFTForm(?:\.jsx)?)['"]/.test(readFileSync(f, 'utf8')));
  expect(loading).toEqual([]);
  expect(readFileSync('src/components/ComputationalNFT/RecipeBuilder.jsx', 'utf8')).not.toMatch(/Create Computational NFT/);
});
