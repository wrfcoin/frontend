/** The "SDKs & Tools" tab of the developer portal. */
import React from 'react';
import DemoSurfaceGate from '../common/DemoSurfaceGate';
import { DEVELOPER_KIT_STATUS } from '../../config/developerKits';

// Both builds say the same thing until a kit is published.
const SDKDownloads = () => (
  <DemoSurfaceGate
    title={DEVELOPER_KIT_STATUS}
    description="There is nothing to install yet."
    testId="sdk-downloads"
  >
    <p>{DEVELOPER_KIT_STATUS}</p>
  </DemoSurfaceGate>
);

export default SDKDownloads;
