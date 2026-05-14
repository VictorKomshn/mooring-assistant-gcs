// src/components/DashboardUI.jsx
import React from 'react';
import { useAppStore } from '../store/useAppStore';
import { rosService } from '../ros/rosService';
import { 
  Wifi, WifiOff, AlertTriangle, Crosshair, 
  Navigation, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Square,
  Settings
} from 'lucide-react';
import ui from '../styles/ui.module.css'; // Импортируем наш UI Kit

export const DashboardUI = () => {
  const { connectionStatus, mode, isCameraLocked, telemetry, setMode, toggleCameraLock } = useAppStore();

  const handleTeleop = (linearX, angularZ) => {
    rosService.publishTwist(linearX, angularZ);n
  };

  return (
    <div className={ui.overlayWrapper}>
      
      {/* --- ВЕРХНЯЯ ПАНЕЛЬ (Статус и Режим) --- */}
      <div className={ui.panel} style={{ position: 'absolute', top: 20, left: 20, display: 'flex', gap: '20px' }}>
        <div>
          <h2 className={ui.title}>Catamaran GCS</h2>
          <div className={`${ui.flexRow} ${['CONNECTED', 'MOCK'].includes(connectionStatus) ? ui.statusOnline : ui.statusOffline}`}>
                {['CONNECTED', 'MOCK'].includes(connectionStatus) ? <Wifi size={16} /> : <WifiOff size={16} />}
                <span style={{ fontSize: '14px' }}>
                    {connectionStatus === 'MOCK' ? 'MOCK MODE' : connectionStatus}
                </span>
            </div>
        </div>

        <div style={{ borderLeft: '1px solid #444', paddingLeft: '20px' }} className={ui.flexRow}>
          <button 
            className={`${ui.btn} ${mode === 'AUTONOMOUS' ? ui.btnPrimary : ui.btnDanger}`}
            onClick={() => setMode(mode === 'AUTONOMOUS' ? 'MANUAL' : 'AUTONOMOUS')}
          >
            {mode} MODE
          </button>
          
          <button 
            className={`${ui.btn} ${isCameraLocked ? ui.btnOutlineActive : ui.btnOutlineInactive}`}
            onClick={toggleCameraLock}
          >
            <Crosshair size={16} />
            {isCameraLocked ? 'Cam Locked' : 'Free Cam'}
          </button>

          <button 
            className={`${ui.btn} ${ui.btnOutlineInactive}`}
            onClick={() => useAppStore.getState().setSettingsOpen(true)}
            style={{ marginLeft: '10px', padding: '8px' }}
            title="Настройки"
          >
            <Settings size={18} />
          </button>
        </div>
      </div>

      {/* --- ПАНЕЛЬ ТЕЛЕМЕТРИИ (Справа) --- */}
      <div className={ui.panel} style={{ position: 'absolute', top: 20, right: 20, width: '250px' }}>
        <h3 className={`${ui.flexRow} ${ui.subtitle}`}>
          <Navigation size={16} /> TELEMETRY
        </h3>
        
        <div className={ui.telemetryGrid}>
          <div><strong>X:</strong> {telemetry.x.toFixed(2)}m</div>
          <div><strong>Y:</strong> {telemetry.y.toFixed(2)}m</div>
          <div><strong>HDG:</strong> {(((telemetry.heading * 180) / Math.PI + 360) % 360).toFixed(1)}°</div>
          <div><strong>SPD:</strong> {telemetry.linearSpeed.toFixed(2)} m/s</div>
        </div>

        {telemetry.replanAlert && (
          <div className={`${ui.flexRow} ${ui.alertBox}`}>
            <AlertTriangle size={16} />
            TEB PLANNER STUCK! REPLANNING...
          </div>
        )}
      </div>

      {/* --- ПАНЕЛЬ РУЧНОГО УПРАВЛЕНИЯ (Внизу справа) --- */}
      {mode === 'MANUAL' && (
        <div className={ui.panel} style={{ position: 'absolute', bottom: 30, right: 30, borderRadius: '20px' }}>
          <div className={ui.joystickGrid}>
            <div />
            <button className={ui.iconBtn} onClick={() => handleTeleop(1.0, 0.0)}><ArrowUp size={24} /></button>
            <div />
            
            <button className={ui.iconBtn} onClick={() => handleTeleop(0.0, 0.5)}><ArrowLeft size={24} /></button>
            <button className={`${ui.iconBtn} ${ui.iconBtnDanger}`} onClick={() => handleTeleop(0.0, 0.0)}>
              <Square size={20} fill="currentColor" />
            </button>
            <button className={ui.iconBtn} onClick={() => handleTeleop(0.0, -0.5)}><ArrowRight size={24} /></button>
            
            <div />
            <button className={ui.iconBtn} onClick={() => handleTeleop(-1.0, 0.0)}><ArrowDown size={24} /></button>
            <div />
          </div>
        </div>
      )}
    </div>
  );
};