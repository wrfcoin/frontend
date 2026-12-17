/**
 * @jest-environment jsdom
 *
 * Ecowitt behind VITE_STATION_BRAND_ECOWITT (default off): the brand choice, the keys it checks and
 * the provider it registers. Fake keys, MACs and coordinates; the service is mocked.
 */
import { jest } from '@jest/globals';
import React, { useState } from 'react';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

const registerStationMock = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const verifyStationKeyMock = jest.fn<(...args: unknown[]) => Promise<unknown>>();

await jest.unstable_mockModule('react-router', () => ({ useNavigate: () => jest.fn() }));

const passthrough = ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children);
await jest.unstable_mockModule('@mui/material', () => ({
  Box: passthrough,
  Stepper: passthrough,
  Step: passthrough,
  StepLabel: passthrough,
  Typography: ({ children, ...rest }: { children?: React.ReactNode }) =>
    React.createElement('span', { 'data-testid': (rest as Record<string, unknown>)['data-testid'] }, children),
  CircularProgress: () => React.createElement('span', null, 'Loading'),
  Chip: ({ label }: { label?: React.ReactNode }) => React.createElement('span', null, label),
}));

await jest.unstable_mockModule('../../components/DesignSystem', () => ({
  WrfButton: ({ children, onClick, disabled }: { children?: React.ReactNode; onClick?: () => void; disabled?: boolean }) =>
    React.createElement('button', { onClick, disabled }, children),
  WrfCard: passthrough,
  WrfInput: ({ label, value, onChange }: { label?: string; value?: string; onChange?: (e: unknown) => void }) =>
    React.createElement('input', { 'aria-label': label, value: value ?? '', onChange }),
  WrfAlert: ({ children, title }: { children?: React.ReactNode; title?: string }) =>
    React.createElement('div', { role: 'alert' }, title && React.createElement('strong', null, title), children),
}));

await jest.unstable_mockModule('../../services/apiClient', () => ({
  FAUCET_DISCLAIMER: 'Experimental testnet only.',
  // The page's own-wallet hook (W28) loads the wallet provider manager, which imports walletService.
  walletService: {},
  stationRegistrationService: {
    requestFaucetChallenge: jest.fn(),
    claimFaucet: jest.fn(),
    registerStation: registerStationMock,
    verifyStationKey: verifyStationKeyMock,
    getStationRewardProgress: jest.fn(async () => {
      throw new Error('not under test');
    }),
  },
}));

const { ConfirmStep, StationStep } = await import('../ConnectStationPage');
type Form = Parameters<typeof StationStep>[0]['form'];
type Device = { name: string; mac?: string; latitude?: number | null; longitude?: number | null };

const EMPTY: Form = { name: '', latitude: '', longitude: '', location: '', apiKey: 'fake-api', appKey: 'fake-app', hardware: '' };
const A: Device = { name: 'Fake Garden', mac: 'AA:AA:AA:AA:AA:01', latitude: 10.1, longitude: -20.1 };

/** Holds form, verified and devices like the page does, and can unmount the step (as going to Confirm does). */
function Harness({ onForm, show = true }: { onForm: (f: Form) => void; show?: boolean }) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [verified, setVerified] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]);
  onForm(form);
  return show ? (
    <StationStep
      form={form}
      setForm={setForm}
      verified={verified}
      setVerified={setVerified}
      devices={devices}
      setDevices={setDevices}
      onContinue={jest.fn()}
    />
  ) : null;
}


type Env = { __VITE_ENV__?: Record<string, string | undefined> };
const g = globalThis as unknown as Env;
let previousEnv: Record<string, string | undefined> | undefined;
function setBrandSwitch(value: string | undefined) {
  g.__VITE_ENV__ = { ...(g.__VITE_ENV__ ?? {}) };
  if (value === undefined) delete g.__VITE_ENV__.VITE_STATION_BRAND_ECOWITT;
  else g.__VITE_ENV__.VITE_STATION_BRAND_ECOWITT = value;
}

beforeEach(() => {
  previousEnv = g.__VITE_ENV__ ? { ...g.__VITE_ENV__ } : undefined;
  registerStationMock.mockReset();
  verifyStationKeyMock.mockReset();
});
afterEach(() => {
  g.__VITE_ENV__ = previousEnv;
});

describe('Ecowitt brand switch', () => {
  it.each([undefined, '', 'TRUE', '1', 'false'])('off (%p): no brand choice, Ambient keys checked as before', async (value) => {
    setBrandSwitch(value);
    verifyStationKeyMock.mockResolvedValue({ valid: true, devices: [] });
    render(<Harness onForm={() => undefined} />);
    expect(screen.queryByText('Which brand is your station?')).toBeNull();
    expect(screen.getByLabelText('Ambient API Key')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    expect(verifyStationKeyMock).toHaveBeenCalledWith({ provider: 'ambient', apiKey: 'fake-api', appKey: 'fake-app' });
  });

  it('on: picking Ecowitt clears the old keys, relabels the fields and checks the keys with provider ecowitt', async () => {
    setBrandSwitch('true');
    verifyStationKeyMock.mockResolvedValue({ valid: true, devices: [{ name: 'Fake Gateway', mac: 'CC:CC:CC:CC:CC:03', latitude: 12.34, longitude: -45.67 }] });
    let latest = EMPTY;
    render(<Harness onForm={(f) => { latest = f; }} />);
    expect(screen.getByText('Which brand is your station?')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Ecowitt'));
    });
    expect(latest.provider).toBe('ecowitt');
    expect(latest.apiKey).toBe('');
    expect(latest.appKey).toBe('');
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Ecowitt API Key'), { target: { value: 'eco-api' } });
      fireEvent.change(screen.getByLabelText('Ecowitt Application Key'), { target: { value: 'eco-app' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    expect(verifyStationKeyMock).toHaveBeenCalledWith({ provider: 'ecowitt', apiKey: 'eco-api', appKey: 'eco-app' });
    expect(latest.mac).toBe('CC:CC:CC:CC:CC:03');
    // 0.1 degree, whatever the provider reported.
    expect(latest.latitude).toBe('12.3');
    expect(latest.longitude).toBe('-45.7');
  });

  it('on: switching brand after a verify drops the verification and the device', async () => {
    setBrandSwitch('true');
    verifyStationKeyMock.mockResolvedValue({ valid: true, devices: [A] });
    let latest = EMPTY;
    render(<Harness onForm={(f) => { latest = f; }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    expect(latest.mac).toBe(A.mac);
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Ecowitt'));
    });
    expect(latest.mac).toBeUndefined();
    expect(screen.getByRole('button', { name: /Review & Register/ })).toBeDisabled();
  });

  it('on: after switching brand, the new device fills name and coordinates, never the old device\'s (review fix)', async () => {
    setBrandSwitch('true');
    const C = { name: 'Fake Gateway', mac: 'CC:CC:CC:CC:CC:03', latitude: 12.34, longitude: -45.67 };
    verifyStationKeyMock.mockResolvedValueOnce({ valid: true, devices: [A] }).mockResolvedValueOnce({ valid: true, devices: [C] });
    let latest = EMPTY;
    render(<Harness onForm={(f) => { latest = f; }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    expect(latest.latitude).toBe('10.1');
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Ecowitt'));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Ecowitt API Key'), { target: { value: 'eco-api' } });
      fireEvent.change(screen.getByLabelText('Ecowitt Application Key'), { target: { value: 'eco-app' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    expect(latest.mac).toBe(C.mac);
    expect(latest.name).toBe('Fake Gateway');
    expect(latest.latitude).toBe('12.3');
    expect(latest.longitude).toBe('-45.7');
  });

  // Review fix (2nd): which values a device filled in is tracked in the form, not read from the current device
  // list, so paths that empty the list first still let a brand switch clear them.
  const C = { name: 'Fake Gateway', mac: 'CC:CC:CC:CC:CC:03', latitude: 12.34, longitude: -45.67 };
  async function switchToEcowittAndVerify() {
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Ecowitt'));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Ecowitt API Key'), { target: { value: 'eco-api' } });
      fireEvent.change(screen.getByLabelText('Ecowitt Application Key'), { target: { value: 'eco-app' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
  }

  it('on: verify, edit a key, switch brand, verify: the new device fills its own name and coordinates', async () => {
    setBrandSwitch('true');
    verifyStationKeyMock.mockResolvedValueOnce({ valid: true, devices: [A] }).mockResolvedValueOnce({ valid: true, devices: [C] });
    let latest = EMPTY;
    render(<Harness onForm={(f) => { latest = f; }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    expect(latest.latitude).toBe('10.1');
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Ambient API Key'), { target: { value: 'fake-api-2' } });
    });
    await switchToEcowittAndVerify();
    expect(latest.mac).toBe(C.mac);
    expect(latest.name).toBe('Fake Gateway');
    expect(latest.latitude).toBe('12.3');
    expect(latest.longitude).toBe('-45.7');
  });

  it('on: verify, keys refused on a re-check, switch brand, verify: the new device fills its own name and coordinates', async () => {
    setBrandSwitch('true');
    verifyStationKeyMock
      .mockResolvedValueOnce({ valid: true, devices: [A] })
      .mockResolvedValueOnce({ valid: false, message: 'Keys revoked.' })
      .mockResolvedValueOnce({ valid: true, devices: [C] });
    let latest = EMPTY;
    render(<Harness onForm={(f) => { latest = f; }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    expect(latest.name).toBe('Fake Garden');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    expect(latest.mac).toBeUndefined();
    await switchToEcowittAndVerify();
    expect(latest.mac).toBe(C.mac);
    expect(latest.name).toBe('Fake Gateway');
    expect(latest.latitude).toBe('12.3');
    expect(latest.longitude).toBe('-45.7');
  });

  it('on: coordinates the owner typed survive a key edit and a brand switch', async () => {
    setBrandSwitch('true');
    verifyStationKeyMock.mockResolvedValueOnce({ valid: true, devices: [A] }).mockResolvedValueOnce({ valid: true, devices: [C] });
    let latest = EMPTY;
    render(<Harness onForm={(f) => { latest = f; }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '33.3' } });
      fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '-44.4' } });
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Ambient API Key'), { target: { value: 'fake-api-2' } });
    });
    await switchToEcowittAndVerify();
    expect(latest.name).toBe('Fake Gateway');
    expect(latest.latitude).toBe('33.3');
    expect(latest.longitude).toBe('-44.4');
  });

  it('on: a coordinate the owner retyped to the device\'s own value is the owner\'s and survives a brand switch', async () => {
    setBrandSwitch('true');
    verifyStationKeyMock.mockResolvedValueOnce({ valid: true, devices: [A] }).mockResolvedValueOnce({ valid: true, devices: [C] });
    let latest = EMPTY;
    render(<Harness onForm={(f) => { latest = f; }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '10.' } });
      fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '10.1' } });
    });
    await switchToEcowittAndVerify();
    expect(latest.latitude).toBe('10.1');
    expect(latest.longitude).toBe('-45.7');
  });

  it('on: a name the owner typed survives a brand switch', async () => {
    setBrandSwitch('true');
    verifyStationKeyMock.mockResolvedValueOnce({ valid: true, devices: [A] });
    let latest = EMPTY;
    render(<Harness onForm={(f) => { latest = f; }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Station name'), { target: { value: 'My own name' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Ecowitt'));
    });
    expect(latest.name).toBe('My own name');
    expect(latest.latitude).toBe('');
  });

  it('Confirm registers with the brand picked and names it', async () => {
    registerStationMock.mockResolvedValue({ stationId: 'pws-0000000000000001' });
    const form: Form = { ...EMPTY, name: 'Fake Garden', latitude: '12.3', longitude: '-45.7', provider: 'ecowitt', mac: 'CC:CC:CC:CC:CC:03' };
    render(<ConfirmStep address="0xabc" form={form} />);
    expect(screen.getByText('Ecowitt')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Register/ }));
    });
    expect(registerStationMock).toHaveBeenCalledWith(expect.objectContaining({ provider: 'ecowitt', apiKey: 'fake-api', appKey: 'fake-app', mac: 'CC:CC:CC:CC:CC:03' }));
  });

  it('Confirm without a brand stays Ambient', async () => {
    registerStationMock.mockResolvedValue({ stationId: 'pws-0000000000000001' });
    render(<ConfirmStep address="0xabc" form={{ ...EMPTY, name: 'Fake', latitude: '1.0', longitude: '2.0' }} />);
    expect(screen.getByText('Ambient Weather')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Register/ }));
    });
    expect(registerStationMock).toHaveBeenCalledWith(expect.objectContaining({ provider: 'ambient' }));
  });
});
