import { useRef, useState } from 'react';
import { ChartNoAxesCombined, FileUp, FlaskConical } from 'lucide-react';
import { validComparison } from '../data/forecastComparison/validate';
import { example } from '../data/forecastComparison/example';
import ComparisonResults from './ComparisonResults';
import './ForecastComparison.css';

const maxBytes = 2 * 1024 * 1024;

export default function ForecastComparison() {
  const input = useRef(null);
  const opener = useRef(null);
  const [report, setReport] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function open(file) {
    setReport(null);
    setMessage('');
    if (file && file.size > maxBytes) {
      setMessage('Choose a comparison file of 2 MiB or less.');
      return;
    }
    setBusy(true);
    try {
      const data = file ? JSON.parse(await file.text()) : example;
      if (!validComparison(data) || (!file && data.source !== 'synthetic')) throw new Error();
      setReport(data);
    } catch {
      setMessage('Could not open this comparison. Check that the file is a complete WRFComp comparison v1 report.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fa-view compare">
      <header className="fc-head">
        <div>
          <h1>Compare forecasts</h1>
          <p className="fc-lede">Compare two methods with the same baseline on matching airport observations.</p>
        </div>
        <div className="fa-actions">
          <input ref={input} hidden type="file" accept=".json,application/json" aria-label="Comparison JSON" disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void open(file);
            }} />
          <button type="button" ref={opener} disabled={busy} onClick={() => input.current.click()}>
            <FileUp size={16} aria-hidden />Open comparison
          </button>
          {report
            ? <button type="button" onClick={() => { setReport(null); opener.current.focus(); }}>Close comparison</button>
            : <button type="button" disabled={busy} onClick={() => open()}><FlaskConical size={16} aria-hidden />View synthetic example</button>}
        </div>
      </header>
      {report ? <ComparisonResults report={report} /> : (
        <div className="fa-intro">
          <ChartNoAxesCombined size={36} aria-hidden />
          {message ? <h2 role="alert">{message}</h2> : <h2 role="status">{busy ? 'Reading comparison…' : 'No comparison loaded'}</h2>}
          <p>Open a WRFComp comparison v1 JSON file up to 2 MiB. The file stays in this tab.</p>
          <p>Use public reports only. Keep entries and receipts private.</p>
        </div>
      )}
    </div>
  );
}
