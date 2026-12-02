/**
 * Data Management Dashboard
 *
 * Two tabs:
 *  1. Datasets               — coverage chart + each public dataset's metadata
 *  2. Locations Summary       — map + locations and location_attributes table
 *
 * All tab contents are lazy-mounted (on first visit) and kept mounted thereafter
 * so that map state is preserved across tab switches.
 */
import { useState } from 'react';

import DatasetsSummaryTab from './components/DatasetsSummaryTab';
import LocationsSummaryTab from './components/LocationsSummaryTab';

const TABS = [
  { id: 'datasets', label: 'Datasets' },
  { id: 'locations', label: 'Locations Summary' },
];

const Dashboard = () => {
  const [activeTab, setActiveTab] = useState('datasets');
  // Track which tabs have ever been activated so we lazy-mount them
  const [visitedTabs, setVisitedTabs] = useState(new Set(['datasets']));

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    setVisitedTabs((prev) => new Set([...prev, tabId]));
  };

  return (
    <div
      className="d-flex flex-column"
      style={{ height: 'calc(100dvh - 56px)', overflow: 'hidden', padding: '12px', gap: '8px' }}
    >
      {/* Tab navigation */}
      <ul className="nav nav-tabs" style={{ flex: '0 0 auto' }}>
        {TABS.map((tab) => (
          <li key={tab.id} className="nav-item">
            <button
              className={`nav-link${activeTab === tab.id ? ' active' : ''}`}
              onClick={() => handleTabChange(tab.id)}
              style={{ fontSize: '0.88rem', padding: '6px 16px' }}
            >
              {tab.label}
            </button>
          </li>
        ))}
      </ul>

      {/* Tab content — all tabs kept mounted once visited, hidden via display:none */}
      <div style={{ flex: '1 1 0', minHeight: 0, position: 'relative' }}>
        {visitedTabs.has('datasets') && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: activeTab === 'datasets' ? 'flex' : 'none',
              flexDirection: 'column',
            }}
          >
            <DatasetsSummaryTab />
          </div>
        )}

        {visitedTabs.has('locations') && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: activeTab === 'locations' ? 'flex' : 'none',
              flexDirection: 'column',
            }}
          >
            <LocationsSummaryTab isActive={activeTab === 'locations'} />
          </div>
        )}
      </div>
    </div>
  );
};

export default Dashboard;
