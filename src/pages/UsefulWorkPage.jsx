import { Link } from 'react-router-dom';
import { useIsDarkTheme } from '../theme/ThemeProvider';
import { isPublicReadonlyEnabled } from '../config/contractSurfacePolicy';
import WeatherStory from '../components/weatherStory/WeatherStory';
import '../components/weatherStory/useful.css';

const stages = [
  {
    title: 'Inputs',
    mining: 'Transactions → Block header',
    forecast: 'Past readings → Model inputs',
    bitcoin: 'A miner chooses transactions and builds a candidate block linked to the previous one.',
    weather:
      'Forecasters start with weather data available now, such as past observations and a shared weather model.',
  },
  {
    title: 'Compute',
    mining: 'Nonce → New hash',
    forecast: 'CPU / GPU → Model forecast',
    bitcoin:
      'Mining machines vary a number called the nonce and other fields, trying many different block headers.',
    weather:
      'Your CPU or GPU runs a model. A forecaster can change how much weight each input gets and see whether that improves accuracy.',
  },
  {
    title: 'Commit',
    mining: 'Hash ≤ target → Publish block',
    forecast: '18.4 °C → Saved in advance',
    bitcoin: 'A miner finds a block header whose hash meets the network target and broadcasts the block.',
    weather:
      'Record the prediction before the deadline. In this example the forecast is 18.4 °C in 12 hours. No one knows the outcome yet.',
  },
  {
    title: 'Check',
    mining: 'Check proof → Immediate',
    forecast: 'Observation → Forecast error',
    bitcoin:
      'Other nodes can check the proof of work right away. They also check the block against the network rules.',
    weather:
      'The thermometer reads 18.9 °C. The prediction was off by 0.5 °C. Anyone with the original forecast and observation can check that difference.',
  },
];

export default function UsefulWorkPage() {
  const dark = useIsDarkTheme();
  return (
    <div className="ws-page" data-tone={dark ? 'dark' : 'light'}>
      <WeatherStory name="useful" stages={stages}>
        <span className="ws-kicker">The idea behind WRFCoin</span>
        <h1>
          What if mining <br />
          could predict <br />
          <em>the weather?</em>
        </h1>
        <p>
          Bitcoin’s decentralization is worth keeping. To us, spending so much computing power on guess after guess
          feels wasteful. We want that work to leave a forecast anyone can check.
        </p>
      </WeatherStory>
      <section className="ws-notes">
        <h2>
          A hash is checked now.
          <br />
          <em>Weather takes time.</em>
        </h2>
        <div>
          <p>
            A forecast has to be recorded before the weather arrives. One close guess could be luck. The real test
            is how often a model beats a simple baseline over many forecasts.
          </p>
          <p>
            WRFCoin Desktop can run forecasts locally on a CPU or GPU and compare them with later observations.
            Forecast accuracy measures skill. It doesn’t prove how much computing power was used. Forecast accuracy
            does not decide who makes blocks.
          </p>
          {isPublicReadonlyEnabled(import.meta.env?.VITE_PUBLIC_READONLY_PATHS) && (
            <Link to="/forecast-check">Explore forecast checks →</Link>
          )}
        </div>
      </section>
    </div>
  );
}
