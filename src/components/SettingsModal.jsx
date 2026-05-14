import React from 'react';
import { useAppStore } from '../store/useAppStore';
import { X, Layers, Settings2 } from 'lucide-react';
import ui from '../styles/ui.module.css';

export const SettingsModal = () => {
  const { isSettingsOpen, setSettingsOpen, showHeatmap, toggleHeatmap } = useAppStore();

  if (!isSettingsOpen) return null;

  return (
    <div className={ui.modalBackdrop} onClick={() => setSettingsOpen(false)}>
      <div className={ui.modalContent} onClick={(e) => e.stopPropagation()}>
        
        <div className={ui.modalHeader}>
          <h2 className={ui.title} style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings2 size={20} />
            GCS Settings
          </h2>
          <button 
            className={ui.iconBtn} 
            style={{ background: 'transparent', border: '1px solid #444' }} 
            onClick={() => setSettingsOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className={ui.modalBody}>
          
          <div>
            <h3 className={ui.subtitle}>Map layers</h3>
            <div className={ui.settingRow}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '15px' }}>
                <Layers size={18} color="#9ca3af" />
                <span>Display Heatmap</span>
              </div>
              
              <label className={ui.switch}>
                <input 
                  type="checkbox" 
                  checked={showHeatmap} 
                  onChange={toggleHeatmap} 
                />
                <span className={ui.slider}></span>
              </label>
            </div>
            
          </div>
        </div>
      </div>
    </div>
  );
};