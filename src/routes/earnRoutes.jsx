import React from 'react';
import { Route } from 'react-router-dom';
import DeprecatedRedirect from '../components/common/DeprecatedRedirect';
import { STATION_SETUP_PATH } from '../config/setupPaths';

/** Connecting a station is part of Get started; both of its old addresses lead there. */
export default function earnRoutes() {
  return (
    <>
      <Route path="/earn" element={<DeprecatedRedirect to={STATION_SETUP_PATH} keepQuery />} />
      <Route path="/connect-station" element={<DeprecatedRedirect to={STATION_SETUP_PATH} keepQuery />} />
    </>
  );
}
