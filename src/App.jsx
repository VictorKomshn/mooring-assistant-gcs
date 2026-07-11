// src/App.jsx
import React, { useEffect } from 'react';
import { DashboardUI } from './components/DashboardUI';
import { SettingsModal } from './components/SettingsModal';
import { MapCanvas } from './map/MapCanvas';
import { rosService } from './ros/rosService';
import { useAppStore } from './store/useAppStore';

export const USE_MOCK = false;

function App() {
  const { setConnectionStatus } = useAppStore();

  useEffect(() => {
    if (USE_MOCK) {
      // Имитируем успешное подключение через секунду
      setConnectionStatus('CONNECTING');
      setTimeout(() => setConnectionStatus('MOCK'), 1000);
    } else {
      // Реальное подключение к ROS
      rosService.connect();
    }

    return () => {
      if (!USE_MOCK && rosService.ros) {
        rosService.ros.close();
      }
    };
  }, [setConnectionStatus]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <DashboardUI />
      <SettingsModal />
      <MapCanvas />
    </div>
  );
}

export default App;
