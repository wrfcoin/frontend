import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import UsefulWorkPage from '../UsefulWorkPage';

it('explains both kinds of work and preserves the recorded forecast through verification', () => {
  render(
    <MemoryRouter>
      <UsefulWorkPage />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/What if mining could predict the weather/i);
  expect(screen.getByText(/Forecast accuracy does not decide who makes blocks/)).toBeInTheDocument();
  const next = screen.getByRole('button', { name: 'Next stage' });
  fireEvent.click(next);
  expect(screen.getByText(/vary a number called the nonce/i)).toBeInTheDocument();
  fireEvent.click(next);
  expect(screen.getByText(/18.4 °C in 12 hours/)).toBeInTheDocument();
  fireEvent.click(next);
  expect(screen.getByText(/18.9 °C.*0.5 °C/)).toBeInTheDocument();
  expect(document.querySelector('picture img')).toHaveAttribute(
    'src',
    '/scenes/useful/poster-3-desktop-dark.webp',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Previous stage' }));
  expect(screen.getByRole('button', { name: 'Commit' })).toHaveAttribute('aria-pressed', 'true');
});
